import { entitlementsFor } from "../lib/plan-config.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, desc, eq, gt, ne } from "drizzle-orm";
import { isUniqueViolation, platformAdmin, rawDb, scopedDb, schema } from "@sector/db";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { generateSessionToken, hashSessionToken, sessionExpiry, setSessionCookie, clearSessionCookie, SESSION_COOKIE_NAME } from "../auth/session.js";
import { clearFailedLogins, loginBlocked, recordFailedLogin } from "../auth/login-limit.js";
import { authenticate, logSecurityEvent } from "../auth/middleware.js";
import { consumeResetToken, createResetToken } from "../auth/password-reset.js";
import { sendDuplicateSignupEmail, sendPasswordResetEmail, sendWelcomeEmail } from "../lib/email.js";
import { PITCH_DEMO } from "@sector/shared/demo";
import { recordFunnelEvent } from "../lib/funnel.js";
import { LEGAL_VERSION } from "../lib/legal.js";

// Slice 2 — see docs/plans/phase-0-1-roadmap.md and the ADR-0002/ADR-0005
// confirmations in conversation history. Signup self-declares FCRA/PAN/
// 12A/80G per the roadmap's stated Slice 2 objective — none of it is
// independently verified here (see schema.ts's comment on
// organizationProfiles).

const SignupSchema = z.object({
  organizationName: z.string().min(2).max(200),
  name: z.string().min(1).max(200),
  email: z.string().email(),
  password: z.string().min(10).max(200),
  fcraSelfDeclared: z.boolean().optional(),
  fcraRegistrationNo: z.string().max(100).optional(),
  panNumber: z.string().max(20).optional(),
  section12ANumber: z.string().max(50).optional(),
  section80GNumber: z.string().max(50).optional(),
  websiteUrl: z.string().url().optional(),
  // Self-declared; ops read it before granting a paid plan (full report spec, access rules).
  orgType: z.enum(["ngo", "csr", "foundation", "social_enterprise"]).optional(),
  // Must be true: the signup form's "I agree to the Terms of Service and Privacy Policy" box.
  acceptTerms: z.boolean().optional(),
  // Set by the web app when the visitor arrived from a free audit (funnel measurement only).
  fromAudit: z.boolean().optional(),
});

const ResetRequestSchema = z.object({ email: z.string().email() });
const ResetConfirmSchema = z.object({ token: z.string().min(16).max(200), password: z.string().min(10).max(200) });
const RESET_REQUEST_ACK = {
  message: "If an account exists for that email, a reset link will be sent to you. If nothing arrives within a working day, contact SEctOr.",
};

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// A hash of a random, never-issued password — verified against on a
// "user not found" login attempt so the response takes roughly the same
// time either way (email enumeration via timing is a real, cheap attack).
const DUMMY_HASH =
  "$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/auth/signup",
    {
      config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
    },
    async (request, reply) => {
      const parsed = SignupSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "invalid_input",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        });
      }
      const input = parsed.data;
      // Enforced here, not only by the form's required checkbox. Time and version are set by the server.
      if (input.acceptTerms !== true) {
        return reply.status(400).send({ error: "terms_not_accepted", message: "Agree to the Terms of Service and Privacy Policy to create an account." });
      }

      try {
        const result = await rawDb.transaction(async (tx: Parameters<Parameters<typeof rawDb.transaction>[0]>[0]) => {
          const passwordHash = await hashPassword(input.password);

          const [user] = await tx
            .insert(schema.users)
            .values({ email: input.email.toLowerCase(), passwordHash, name: input.name, termsAcceptedAt: new Date(), termsVersion: LEGAL_VERSION })
            .returning();

          const [org] = await tx
            .insert(schema.organizations)
            .values({ name: input.organizationName })
            .returning();

          await tx.insert(schema.memberships).values({
            userId: user!.id,
            organizationId: org!.id,
            role: "owner",
          });

          await tx.insert(schema.organizationProfiles).values({
            organizationId: org!.id,
            fcraSelfDeclared: input.fcraSelfDeclared ?? false,
            fcraRegistrationNo: input.fcraRegistrationNo,
            panNumber: input.panNumber,
            section12ANumber: input.section12ANumber,
            section80GNumber: input.section80GNumber,
            websiteUrl: input.websiteUrl,
            orgType: input.orgType,
          });

          return { user: user!, org: org! };
        });

        const token = generateSessionToken();
        await rawDb.insert(schema.sessions).values({
          userId: result.user.id,
          tokenHash: hashSessionToken(token),
          expiresAt: sessionExpiry(),
        });
        setSessionCookie(reply, token);

        await logSecurityEvent({
          organizationId: result.org.id,
          userId: result.user.id,
          action: "signup_success",
          result: "success",
        });
        if (input.fromAudit) await recordFunnelEvent({ event: "signup_from_audit", url: input.websiteUrl, organizationId: result.org.id });
        // Best effort and not awaited: a slow or missing email provider never delays signup.
        void sendWelcomeEmail({ userId: result.user.id, to: result.user.email, name: result.user.name, organizationName: result.org.name })
          .catch((err) => request.log.error(err, "welcome email failed"));

        return reply.status(201).send({
          organizationId: result.org.id,
          organizationName: result.org.name,
          userId: result.user.id,
          role: "owner",
        });
      } catch (err) {
        // The email already has an account. Saying so would let anyone check who uses SEctOr, so the
        // answer is neutral and the account holder is told by email. The password was hashed above
        // either way, so the timing does not give it away.
        if (isUniqueViolation(err)) {
          const [owner] = await rawDb.select().from(schema.users).where(eq(schema.users.email, input.email.toLowerCase())).limit(1);
          await logSecurityEvent({ userId: owner?.id, action: "signup_duplicate_email", result: "denied" });
          if (owner) void sendDuplicateSignupEmail({ userId: owner.id, to: owner.email, name: owner.name }).catch((e) => request.log.error(e, "duplicate signup email failed"));
          return reply.status(409).send({ error: "signup_unavailable", message: "We couldn't create an account with these details. If you already use SEctOr, log in or reset your password." });
        }
        request.log.error(err, "signup failed");
        return reply.status(500).send({ error: "server_error", message: "Could not create account." });
      }
    },
  );

  app.post(
    "/auth/login",
    {
      config: {
        rateLimit:
          process.env.npm_lifecycle_event === "dev" &&
          process.env.NODE_ENV !== "production" &&
          (process.env.HOST ?? "127.0.0.1") === "127.0.0.1"
            ? false
            : { max: 10, timeWindow: "10 minutes" },
      },
    },
    async (request, reply) => {
      const parsed = LoginSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "invalid_input", message: "Email and password are required." });
      }
      const { email, password } = parsed.data;
      const key = email.toLowerCase();
      if (loginBlocked(key)) {
        await logSecurityEvent({ action: "login_failed", result: "denied", detail: "account_rate_limited" });
        return reply.status(429).send({ error: "too_many_attempts", message: "Too many failed attempts for this account. Wait an hour, or reset your password." });
      }

      const [user] = await rawDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, email.toLowerCase()))
        .limit(1);

      const valid = await verifyPassword(user?.passwordHash ?? DUMMY_HASH, password);

      if (!user || !valid) {
        await logSecurityEvent({
          userId: user?.id,
          action: "login_failed",
          result: "denied",
          detail: user ? "bad_password" : "unknown_email",
        });
        recordFailedLogin(key);
        return reply.status(401).send({ error: "invalid_credentials", message: "Incorrect email or password." });
      }

      clearFailedLogins(key);
      const token = generateSessionToken();
      await rawDb.insert(schema.sessions).values({
        userId: user.id,
        tokenHash: hashSessionToken(token),
        expiresAt: sessionExpiry(),
      });
      setSessionCookie(reply, token);

      await logSecurityEvent({ userId: user.id, action: "login_success", result: "success" });

      return reply.status(200).send({ userId: user.id });
    },
  );

  // Step 1 of the reset flow: create a single-use token and email the link (Resend,
  // apps/api/src/lib/email.ts; ops fallback is scripts/reset-link.ts). The answer is
  // identical whether or not the account exists, and whether or not the provider
  // accepted the message — no enumeration, and no second channel to probe. Delivery
  // outcomes go to the security log and the server log, never to the response.
  app.post("/auth/password-reset/request", { config: { rateLimit: { max: 5, timeWindow: "10 minutes" } } }, async (request, reply) => {
    const parsed = ResetRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: "invalid_input", message: "Enter the email you signed up with." });
    const [user] = await rawDb.select().from(schema.users).where(eq(schema.users.email, parsed.data.email.toLowerCase())).limit(1);
    if (!user) {
      await logSecurityEvent({ action: "password_reset_requested", result: "denied", detail: "unknown_email" });
      return reply.status(202).send(RESET_REQUEST_ACK);
    }

    const token = await createResetToken(user.id);
    let detail = "email_sent";
    try {
      if (!(await sendPasswordResetEmail({ to: user.email, name: user.name, token }))) detail = "email_not_configured";
    } catch (err) {
      request.log.error(err, "password reset email failed");
      detail = "email_failed";
    }
    await logSecurityEvent({ userId: user.id, action: "password_reset_requested", result: "success", detail });
    return reply.status(202).send(RESET_REQUEST_ACK);
  });

  app.post("/auth/password-reset/confirm", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (request, reply) => {
    const parsed = ResetConfirmSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: "invalid_input", message: "Choose a password of at least 10 characters." });
    const userId = await consumeResetToken(parsed.data.token, await hashPassword(parsed.data.password));
    if (!userId) {
      await logSecurityEvent({ action: "password_reset_failed", result: "denied" });
      return reply.status(400).send({ error: "invalid_token", message: "This reset link has expired or was already used. Ask SEctOr for a new one." });
    }
    await logSecurityEvent({ userId, action: "password_reset_completed", result: "success" });
    return reply.status(200).send({ message: "Your password has been changed. Log in with your new password." });
  });

  // One click into the shared, read-only sales demo (lib/seed-pitch-demo.ts). Off unless
  // PITCH_DEMO_ENABLED=true. Opens only the fixed demo identity, and only while its organization is
  // still flagged read-only, so this can never sign anyone in to a real organization.
  app.post("/auth/demo", { config: { rateLimit: { max: 20, timeWindow: "10 minutes" } } }, async (_request, reply) => {
    if (process.env.PITCH_DEMO_ENABLED !== "true") return reply.status(404).send({ error: "demo_unavailable", message: "The sample account isn't switched on." });
    const [org] = await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, PITCH_DEMO.organizationId)).limit(1);
    const members = await rawDb.select().from(schema.memberships).where(eq(schema.memberships.userId, PITCH_DEMO.userId));
    if (!org?.readOnlyDemo || members.length !== 1 || members[0]!.organizationId !== org.id) {
      await logSecurityEvent({ action: "pitch_demo_refused", result: "error", detail: "demo not seeded or not read-only" });
      return reply.status(404).send({ error: "demo_unavailable", message: "The sample account hasn't been set up yet." });
    }
    const token = generateSessionToken();
    await rawDb.insert(schema.sessions).values({ userId: PITCH_DEMO.userId, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 4 * 3_600_000) });
    setSessionCookie(reply, token);
    await logSecurityEvent({ organizationId: org.id, userId: PITCH_DEMO.userId, action: "pitch_demo_opened", result: "success" });
    return reply.status(200).send({ organizationName: org.name });
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE_NAME];
    if (token) {
      await rawDb.delete(schema.sessions).where(eq(schema.sessions.tokenHash, hashSessionToken(token)));
    }
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  // ---- Signed-in devices ----
  // A session belongs to a person, not an organization, so every query is limited to the caller's own
  // user id. Another person's session id gets the same 404 as one that doesn't exist.
  const currentHash = (cookies: Record<string, string | undefined>) => hashSessionToken(cookies[SESSION_COOKIE_NAME] ?? "");
  app.get("/auth/sessions", { preHandler: authenticate }, async (request) => {
    const auth = request.auth!, mine = currentHash(request.cookies);
    const rows = await rawDb.select().from(schema.sessions).where(and(eq(schema.sessions.userId, auth.userId), gt(schema.sessions.expiresAt, new Date()))).orderBy(desc(schema.sessions.createdAt));
    // Visitors to the sales demo share one user, so each sees only their own session.
    const shared = auth.userId === PITCH_DEMO.userId;
    return rows.filter((r) => !shared || r.tokenHash === mine).map((r) => ({ id: r.id, createdAt: r.createdAt, expiresAt: r.expiresAt, current: r.tokenHash === mine }));
  });
  app.delete<{ Params: { id: string } }>("/auth/sessions/:id", { preHandler: authenticate }, async (request, reply) => {
    const auth = request.auth!;
    const [gone] = await rawDb.delete(schema.sessions).where(and(eq(schema.sessions.id, request.params.id), eq(schema.sessions.userId, auth.userId))).returning();
    if (!gone) return reply.status(404).send({ error: "not_found", message: "That device is already signed out." });
    if (gone.tokenHash === currentHash(request.cookies)) clearSessionCookie(reply);
    await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "session_revoked", result: "success" });
    return reply.status(204).send();
  });
  app.post("/auth/sessions/revoke-others", { preHandler: authenticate }, async (request) => {
    const auth = request.auth!;
    const gone = await rawDb.delete(schema.sessions).where(and(eq(schema.sessions.userId, auth.userId), ne(schema.sessions.tokenHash, currentHash(request.cookies)))).returning({ id: schema.sessions.id });
    await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "sessions_revoked_others", result: "success", detail: `count=${gone.length}` });
    return { revoked: gone.length };
  });

  app.get("/auth/me", { preHandler: authenticate }, async (request, reply) => {
    const auth = request.auth!;
    const [user] = await rawDb.select().from(schema.users).where(eq(schema.users.id, auth.userId)).limit(1);
    const org = await scopedDb(auth.organizationId).organization.get();
    const profile = await scopedDb(auth.organizationId).organizationProfile.get();

    if (!user || !org) {
      return reply.status(401).send({ error: "unauthenticated", message: "Account not found." });
    }

    return reply.status(200).send({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: auth.role,
      organizationId: org.id,
      organizationName: org.name,
      plan: org.plan,
      // What the plan includes, from plan_configs, so the web app's locked states match the API.
      features: (await entitlementsFor(org)).features,
      websiteUrl: profile?.websiteUrl ?? null,
      readOnlyDemo: org.readOnlyDemo,
      platformAdmin: await platformAdmin.isAdmin(user.id),
    });
  });
}
