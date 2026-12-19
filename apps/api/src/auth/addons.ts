import type { FastifyReply, FastifyRequest } from "fastify";
import { scopedDb } from "@sector/db";
import { activeAddons, addonRequiredMessage, type Addon } from "@sector/shared/addons";

// Add-on gating (build plan 2026-12-19): an extra layer after authenticate/requireRole. Reads only the
// caller's own organization: its plan in force (a lapsed plan reads as Free) and its add-on rows.

export async function addonsFor(organizationId: string, now?: Date): Promise<Set<Addon>> {
  const db = scopedDb(organizationId);
  const [org, grants] = await Promise.all([db.organization.get(), db.addons.withDatabaseTime()]);
  return activeAddons(grants, org?.plan, now ?? grants[0]?.checkedAt);
}

/** preHandler: must come after `authenticate`. Sends 403 addon_required when the add-on is not in force. */
export function requireAddon(addon: Addon) {
  return async function requireAddonHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const orgId = request.auth!.organizationId;
    if ((await addonsFor(orgId)).has(addon)) return;
    const org = await scopedDb(orgId).organization.get();
    await reply.status(403).send({ error: "addon_required", addon, message: addonRequiredMessage(addon, org?.plan) });
  };
}
