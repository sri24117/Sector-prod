import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { rawDb, schema } from "@sector/db";
import { SESSION_COOKIE_NAME, hashSessionToken } from "./session.js";

// Resolves a session cookie into { userId, organizationId, role }. This is
// the one other legitimate use of the RAW (unscoped) db client beyond
// signup/login — by definition, we don't know the organizationId yet;
// deriving it IS this function's job. Once resolved, every route handler
// downstream must use `scopedDb(request.auth.organizationId)`, never
// rawDb — see packages/db/src/client.ts.
//
// Phase 0-1 simplification (see packages/db schema.ts comment on
// Membership): exactly one membership per user is assumed. If a user
// somehow has zero or more than one, that's treated as an auth failure,
// not "pick the first one" — silently picking a membership would be
// exactly the kind of ambiguous tenant-scoping CLAUDE.md §3 forbids.

export interface AuthContext {
  userId: string;
  organizationId: string;
  role: "owner" | "staff" | "viewer";
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export function registerAuthDecorators(app: FastifyInstance): void {
  app.decorateRequest("auth", null);
}

async function logSecurityEvent(fields: {
  organizationId?: string | null;
  userId?: string | null;
  action: string;
  result: "success" | "denied" | "error";
  detail?: string;
}): Promise<void> {
  try {
    await rawDb.insert(schema.securityEventLog).values({
      organizationId: fields.organizationId ?? null,
      userId: fields.userId ?? null,
      action: fields.action,
      result: fields.result,
      detail: fields.detail ?? null,
    });
  } catch {
    // Logging must never break the request it's logging. A logging
    // failure here is a monitoring gap, not a user-facing error.
  }
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies[SESSION_COOKIE_NAME];
  if (!token) {
    return reply.status(401).send({ error: "unauthenticated", message: "No session." });
  }

  const tokenHash = hashSessionToken(token);
  const [session] = await rawDb
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.tokenHash, tokenHash))
    .limit(1);

  if (!session || session.expiresAt.getTime() < Date.now()) {
    if (session) await rawDb.delete(schema.sessions).where(eq(schema.sessions.id, session.id)); // expired: no reason to keep it
    await logSecurityEvent({ action: "session_invalid_or_expired", result: "denied" });
    return reply.status(401).send({ error: "unauthenticated", message: "Session expired or invalid." });
  }

  const memberships = await rawDb
    .select({ organizationId: schema.memberships.organizationId, role: schema.memberships.role, readOnlyDemo: schema.organizations.readOnlyDemo })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.organizationId))
    .where(eq(schema.memberships.userId, session.userId));

  if (memberships.length !== 1) {
    // Zero memberships (shouldn't happen post-signup) or more than one
    // (unsupported in Phase 0-1, see module comment above) — both are
    // refused rather than guessed at.
    await logSecurityEvent({
      userId: session.userId,
      action: "membership_count_invalid",
      result: "error",
      detail: `count=${memberships.length}`,
    });
    return reply.status(401).send({
      error: "unauthenticated",
      message: "Account is not in a supported state. Contact support.",
    });
  }

  const membership = memberships[0]!;
  request.auth = {
    userId: session.userId,
    organizationId: membership.organizationId,
    role: membership.role,
  };

  // The shared sales demo (organizations.read_only_demo) can look at everything and change nothing:
  // no audits of other sites, no WordPress connection, no content generation, no purchases.
  // Every route that changes data uses a method other than GET/HEAD/OPTIONS and runs authenticate().
  if (membership.readOnlyDemo && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    await logSecurityEvent({ organizationId: membership.organizationId, userId: session.userId, action: "demo_write_refused", result: "denied", detail: `${request.method} ${request.routeOptions?.url ?? request.url}` });
    return reply.status(403).send({
      error: "demo_read_only",
      message: "This is a sample account, so changes are switched off. Create a free account to try this with your own website.",
    });
  }
}

export function requireRole(allowed: AuthContext["role"][]) {
  return async function requireRoleHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (!request.auth) {
      // authenticate() must run first in the preHandler chain. This is a
      // route-wiring bug, not a client error — fail loudly in dev.
      return reply.status(500).send({ error: "server_error", message: "Auth context missing." });
    }
    if (!allowed.includes(request.auth.role)) {
      await logSecurityEvent({
        organizationId: request.auth.organizationId,
        userId: request.auth.userId,
        action: "role_check_denied",
        result: "denied",
        detail: `required one of [${allowed.join(",")}], had ${request.auth.role}`,
      });
      return reply.status(403).send({ error: "forbidden", message: "Insufficient role." });
    }
  };
}

export { logSecurityEvent };

/**
 * The signed-in organization behind a request, for public routes that work with or without a
 * session (the plan request form). Never replies and never throws: no session, an expired one,
 * an unsupported membership count or the read-only sales demo all read as "not signed in".
 */
export async function optionalOrganization(request: FastifyRequest): Promise<{ userId: string; organizationId: string } | null> {
  try {
    const token = request.cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const [session] = await rawDb.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, hashSessionToken(token))).limit(1);
    if (!session || session.expiresAt.getTime() < Date.now()) return null;
    const rows = await rawDb
      .select({ organizationId: schema.memberships.organizationId, readOnlyDemo: schema.organizations.readOnlyDemo })
      .from(schema.memberships)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.organizationId))
      .where(eq(schema.memberships.userId, session.userId));
    if (rows.length !== 1 || rows[0]!.readOnlyDemo) return null;
    return { userId: session.userId, organizationId: rows[0]!.organizationId };
  } catch {
    return null;
  }
}
