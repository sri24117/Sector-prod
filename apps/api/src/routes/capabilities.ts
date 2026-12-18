import type { FastifyInstance } from "fastify";
import { scopedDb } from "@sector/db";
import { CONTENT_ALLOWANCE, FEATURES, hasFeature, monthStartIst, nextMonthStartIst, normalizePlan, type Feature } from "@sector/shared/plans";
import { authenticate } from "../auth/middleware.js";
import { workflowReadiness } from "@sector/shared/readiness";
import { siteHost } from "../lib/site-verification.js";
import { packPilot } from "../lib/content-packs.js";

export async function registerCapabilitiesRoutes(app: FastifyInstance, generationOverride = false, researchRequestsAvailable = false): Promise<void> {
  app.get("/organization/capabilities", { preHandler: authenticate }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, profile, wordpress, postiz, used, verification] = await Promise.all([
      db.organization.get(), db.organizationProfile.get(), db.platformConnections.get("wordpress"),
      db.platformConnections.get("postiz"), db.contentAssets.countSince(monthStartIst()), db.siteVerification.get(),
    ]);
    const plan = normalizePlan(org?.plan);
    const generation = generationOverride || !!(process.env.LLM_PROVIDER === "anthropic" && process.env.ANTHROPIC_API_KEY && process.env.LLM_MODEL);
    let verified = false, wordpressMatches = false;
    try {
      const website = new URL(profile?.websiteUrl ?? "");
      verified = !!verification?.verifiedAt && verification.host === siteHost(website.href);
      const connection = new URL(wordpress?.siteUrl ?? "");
      wordpressMatches = website.origin === connection.origin && website.pathname.replace(/\/+$/, "") === connection.pathname.replace(/\/+$/, "");
    } catch { /* Missing or invalid saved URLs cannot claim ownership or a matching connection. */ }
    const capabilities = {
      plan,
      contentPacks: packPilot(req.auth!.organizationId, plan),
      features: Object.fromEntries(Object.entries(FEATURES).map(([id, feature]) => [id, { ...feature, included: hasFeature(plan, id as Feature) }])),
      content: { used, allowance: CONTENT_ALLOWANCE[plan], resetsAt: nextMonthStartIst().toISOString(), generation },
      connections: { wordpress: wordpress?.status === "connected", postiz: postiz?.status === "connected" },
      adGrants: { fcraConfirmed: !!profile?.fcraConfirmedAt, liveMonitoring: false },
      research: { requestsAvailable: researchRequestsAvailable },
      site: { configured: !!profile?.websiteUrl, verified, wordpressMatches },
      services: {
        email: !!(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()),
        credentialStorage: Buffer.from(process.env.CREDENTIAL_ENCRYPTION_KEY ?? "", "base64").length === 32,
      },
    };
    return { ...capabilities, workflows: workflowReadiness(capabilities) };
  });
}
