import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, eq, gt, isNull } from "drizzle-orm";
import { rawDb, scopedDb, schema } from "@sector/db";
import { entitlementsFor } from "../lib/plan-config.js";
import { authenticate, logSecurityEvent, requireRole } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { hashPassword } from "../auth/password.js";
import { generateSessionToken, hashSessionToken, sessionExpiry, setSessionCookie } from "../auth/session.js";
import { emailTransportFromEnv, sendInvitationEmail } from "../lib/email.js";
import { LEGAL_VERSION } from "../lib/legal.js";

const INVITE_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours

const CreateInviteSchema = z.object({
  email: z.string().trim().email().max(200),
  role: z.enum(["owner", "staff", "viewer"]).default("staff"),
});

const AcceptInviteSchema = z.object({
  token: z.string().min(16).max(200),
  name: z.string().trim().min(1).max(200).optional(),
  password: z.string().min(10).max(200).optional(),
  acceptTerms: z.boolean().optional(),
});

export function isPgUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: unknown }).code === "23505";
}

export async function registerInvitationRoutes(app: FastifyInstance): Promise<void> {
  const ownerOnly = [authenticate, requireRole(["owner"])];

  app.post(
    "/invitations",
    {
      preHandler: [...ownerOnly, requireFeature("team_invite")],
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
    },
    async (req, reply) => {
      const parsed = CreateInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "invalid_input",
          message: "Enter a valid email address and role.",
        });
      }

      const auth = req.auth!;
      const db = scopedDb(auth.organizationId);
      const email = parsed.data.email.toLowerCase();

      const org = await db.organization.get();

      if (!org) {
        return reply.status(404).send({ error: "not_found", message: "Organization not found." });
      }

      // Team members per plan (plan_configs): active members plus pending invites.
      const limit = (await entitlementsFor(org)).config.limits.teamMembers;
      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

      let admission: Awaited<ReturnType<typeof db.invitations.admit>>;
      try {
        admission = await db.invitations.admit({
          email,
          role: parsed.data.role,
          tokenHash,
          expiresAt,
          createdBy: auth.userId,
        }, limit);
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return reply.status(409).send({
            error: "invite_already_pending",
            message: "An active invitation already exists for this email.",
          });
        }
        throw err;
      }
      if (admission.error === "seat_limit_reached") {
        return reply.status(429).send({ error: admission.error, message: `Your plan includes up to ${limit} team seats (members plus pending invites). Contact SEctOr if you need more.` });
      }
      if (admission.error) {
        return reply.status(409).send({ error: admission.error, message: admission.error === "already_member"
          ? "This person is already a member of your organization." : "An active invitation already exists for this email." });
      }
      const created = admission.invitation;

      let emailSent = false;
      try {
        emailSent = await sendInvitationEmail({
          to: email,
          organizationName: org.name,
          role: parsed.data.role,
          token: rawToken,
        });
      } catch (err) {
        req.log.error({ err, organizationId: auth.organizationId, invitationId: created.id }, "invitation email failed");
      }

      await logSecurityEvent({
        organizationId: auth.organizationId,
        userId: auth.userId,
        action: "invitation_created",
        result: "success",
        detail: `${created.id}:email_sent=${emailSent}`,
      });

      return reply.status(201).send({
        id: created.id,
        email: created.email,
        role: created.role,
        expiresAt: created.expiresAt,
        emailSent,
      });
    },
  );

  app.get("/invitations", { preHandler: authenticate }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, members, pending] = await Promise.all([
      db.organization.get(),
      db.memberships.findMany(),
      db.invitations.listPending(),
    ]);
    const limit = org ? (await entitlementsFor(org)).config.limits.teamMembers : 0;
    return {
      invitations: pending,
      memberCount: members.length,
      seatLimit: limit,
      emailConfigured: emailTransportFromEnv() !== null,
    };
  });

  app.delete<{ Params: { id: string } }>(
    "/invitations/:id",
    { preHandler: ownerOnly },
    async (req, reply) => {
      const deleted = await scopedDb(req.auth!.organizationId).invitations.revoke(req.params.id);
      if (!deleted) {
        return reply.status(404).send({ error: "not_found", message: "Invitation not found." });
      }
      await logSecurityEvent({
        organizationId: req.auth!.organizationId,
        userId: req.auth!.userId,
        action: "invitation_revoked",
        result: "success",
        detail: deleted.id,
      });
      return reply.status(204).send();
    },
  );

  // Public accept endpoint: rate-limited per IP and returns identical 400 for all invalid token states.
  app.post(
    "/invitations/accept",
    { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (req, reply) => {
      const body = (typeof req.body === "object" && req.body !== null ? req.body : {}) as Record<string, unknown>;
      const queryToken = typeof (req.query as { token?: unknown })?.token === "string" ? (req.query as { token: string }).token : undefined;
      const parsed = AcceptInviteSchema.safeParse({ ...body, token: body.token ?? queryToken });
      if (!parsed.success) {
        return reply.status(400).send({ error: "invalid_token", message: "This invitation link is invalid or has expired." });
      }

      const tokenHash = hashSessionToken(parsed.data.token);

      const outcome = await rawDb.transaction(async (tx) => {
        const [candidate] = await tx.select().from(schema.invitations)
          .where(and(eq(schema.invitations.tokenHash, tokenHash), isNull(schema.invitations.usedAt), gt(schema.invitations.expiresAt, new Date()))).limit(1);
        if (!candidate) return { status: "invalid_token" as const };
        // Same lock/order as invitation admission: converting a pending seat to
        // a membership must be atomic with concurrent owner invitations.
        await tx.select({ id: schema.organizations.id }).from(schema.organizations)
          .where(eq(schema.organizations.id, candidate.organizationId)).for("update");
        const [invite] = await tx
          .update(schema.invitations)
          .set({ usedAt: new Date() })
          .where(
            and(
              eq(schema.invitations.tokenHash, tokenHash),
              eq(schema.invitations.organizationId, candidate.organizationId),
              isNull(schema.invitations.usedAt),
              gt(schema.invitations.expiresAt, new Date()),
            ),
          )
          .returning();

        if (!invite) return { status: "invalid_token" as const };

        const [existingUser] = await tx
          .select()
          .from(schema.users)
          .where(eq(schema.users.email, invite.email.toLowerCase()))
          .limit(1).for("update");

        let userId: string;
        if (existingUser) {
          const memberships = await tx.select({ organizationId: schema.memberships.organizationId }).from(schema.memberships)
            .where(eq(schema.memberships.userId, existingUser.id));
          if (memberships.some((membership) => membership.organizationId !== invite.organizationId)) {
            // Roll back the token claim too. Keep the existing account usable
            // rather than creating a second, unsupported membership.
            throw new Error("ACCOUNT_ORGANIZATION_CONFLICT");
          }
          userId = existingUser.id;
        } else {
          if (!parsed.data.name || !parsed.data.password || parsed.data.acceptTerms !== true) {
            throw new Error("REGISTRATION_REQUIRED");
          }
          const passwordHash = await hashPassword(parsed.data.password);
          const [createdUser] = await tx
            .insert(schema.users)
            .values({
              email: invite.email.toLowerCase(),
              name: parsed.data.name,
              passwordHash,
              termsAcceptedAt: new Date(),
              termsVersion: LEGAL_VERSION,
            })
            .returning();
          userId = createdUser!.id;
        }

        await tx
          .insert(schema.memberships)
          .values({
            userId,
            organizationId: invite.organizationId,
            role: invite.role,
          })
          .onConflictDoNothing();

        const sessionToken = generateSessionToken();
        await tx.insert(schema.sessions).values({
          userId,
          tokenHash: hashSessionToken(sessionToken),
          expiresAt: sessionExpiry(),
        });

        return {
          status: "ok" as const,
          userId,
          organizationId: invite.organizationId,
          role: invite.role,
          sessionToken,
        };
      }).catch((err: unknown) => {
        if (err instanceof Error && err.message === "REGISTRATION_REQUIRED") {
          return { status: "registration_required" as const };
        }
        // Two invitations for a previously unregistered email can race across
        // organizations. The user-email unique constraint lets only one join;
        // the losing transaction must also leave its invite unconsumed.
        if ((err instanceof Error && err.message === "ACCOUNT_ORGANIZATION_CONFLICT") || isPgUniqueViolation(err)) {
          return { status: "account_organization_conflict" as const };
        }
        throw err;
      });

      if (outcome.status === "invalid_token") {
        await logSecurityEvent({ action: "invitation_accept_failed", result: "denied" });
        return reply.status(400).send({ error: "invalid_token", message: "This invitation link is invalid or has expired." });
      }
      if (outcome.status === "registration_required") {
        return reply.status(400).send({
          error: "registration_required",
          message: "Enter your name, a password of at least 10 characters, and accept the terms to join.",
        });
      }
      if (outcome.status === "account_organization_conflict") {
        return reply.status(409).send({ error: "account_organization_conflict",
          message: "This account already belongs to another organization. Sign in to your existing workspace or ask the inviting owner to use a different email address." });
      }

      setSessionCookie(reply, outcome.sessionToken);
      await logSecurityEvent({
        organizationId: outcome.organizationId,
        userId: outcome.userId,
        action: "invitation_accepted",
        result: "success",
      });

      return reply.status(200).send({
        organizationId: outcome.organizationId,
        role: outcome.role,
      });
    },
  );
}
