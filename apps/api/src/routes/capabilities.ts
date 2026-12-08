import type { FastifyInstance } from "fastify";
import { scopedDb } from "@sector/db";
import { CONTENT_ALLOWANCE, FEATURES, hasFeature, monthStartIst, nextMonthStartIst, normalizePlan, type Feature } from "@sector/shared/plans";
import { authenticate } from "../auth/middleware.js";

export async function registerCapabilitiesRoutes(app: FastifyInstance, generationOverride = false, researchRequestsAvailable = false): Promise<void> {
  app.get("/organization/capabilities", { preHandler: authenticate }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, profile, wordpress, postiz, used] = await Promise.all([
      db.organization.get(), db.organizationProfile.get(), db.platformConnections.get("wordpress"),
      db.platformConnections.get("postiz"), db.contentAssets.countSince(monthStartIst()),
    ]);
    const plan = normalizePlan(org?.plan);
    const generation = generationOverride || !!(process.env.LLM_PROVIDER === "anthropic" && process.env.ANTHROPIC_API_KEY && process.env.LLM_MODEL);
    return {
      plan,
      features: Object.fromEntries(Object.entries(FEATURES).map(([id, feature]) => [id, { ...feature, included: hasFeature(plan, id as Feature) }])),
      content: { used, allowance: CONTENT_ALLOWANCE[plan], resetsAt: nextMonthStartIst().toISOString(), generation },
      connections: { wordpress: wordpress?.status === "connected", postiz: postiz?.status === "connected" },
      adGrants: { fcraConfirmed: !!profile?.fcraConfirmedAt, liveMonitoring: false },
      research: { requestsAvailable: researchRequestsAvailable },
    };
  });
}
