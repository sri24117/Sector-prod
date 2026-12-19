import type { FastifyReply, FastifyRequest } from "fastify";
import { platformAdmin } from "@sector/db";
import { logSecurityEvent } from "./middleware.js";

// Gate for the cross-organization admin panel. Runs after authenticate(). Platform admin is a
// separate grant (platform_admins table, set only by scripts/platform-admin.ts), not an
// organization role: an org owner is NOT a platform admin, and a platform admin's normal
// org-facing routes stay scoped to their own organization exactly as before.
//
// Every request through this gate is written to security_event_log, allowed or denied
// (security.md: cross-tenant access is always logged).
export async function requirePlatformAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!request.auth) {
    return reply.status(500).send({ error: "server_error", message: "Auth context missing." });
  }
  const { userId, organizationId } = request.auth;
  const route = `${request.method} ${request.routeOptions.url ?? request.url}`;
  if (!(await platformAdmin.isAdmin(userId))) {
    await logSecurityEvent({ organizationId, userId, action: "platform_admin_denied", result: "denied", detail: route });
    // 404, not 403: the admin surface is not advertised to organization users.
    return reply.status(404).send({ error: "not_found", message: "Not found." });
  }
  const target = (request.params as { id?: string } | undefined)?.id;
  await logSecurityEvent({ organizationId, userId, action: "platform_admin_access", result: "success", detail: target ? `${route} target=${target}` : route });
}
