import type { FastifyReply, FastifyRequest } from "fastify";
import { scopedDb } from "@sector/db";
import { planRequiredMessage, type Feature } from "@sector/shared/plans";
import { entitlementsFor, loadPlanConfigs } from "../lib/plan-config.js";

// Plan gating is an extra layer on top of authenticate/requireRole and the tenant scope: it runs
// before the feature's own code and reads the plan of the caller's own organization only.
// Limits: the plan_configs table (lib/plan-config.ts), defaults in packages/shared/src/plans.ts.

/** Sends 403 plan_required and returns true when the caller's plan does not include `feature`. */
export async function denyUnlessFeature(request: FastifyRequest, reply: FastifyReply, feature: Feature): Promise<boolean> {
  const org = await scopedDb(request.auth!.organizationId).organization.get();
  if (org && (await entitlementsFor(org)).features[feature]) return false;
  await reply.status(403).send({ error: "plan_required", message: planRequiredMessage(feature, await loadPlanConfigs()) });
  return true;
}

/** preHandler: must come after `authenticate`. */
export function requireFeature(feature: Feature) {
  return async function requireFeatureHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    await denyUnlessFeature(request, reply, feature);
  };
}
