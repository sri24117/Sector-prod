import type { FastifyInstance } from "fastify";
import { scopedDb } from "@sector/db";
import { FEATURE_LABELS, lowestPlanWith, type Feature } from "@sector/shared/plans";
import { authenticate } from "../auth/middleware.js";
import { workflowReadiness } from "@sector/shared/readiness";
import { siteHost } from "../lib/site-verification.js";
import { packPilot } from "../lib/content-packs.js";
import { entitlementsFor, loadPlanConfigs } from "../lib/plan-config.js";

export async function registerCapabilitiesRoutes(app: FastifyInstance, generationOverride = false, researchRequestsAvailable = false): Promise<void> {
  app.get("/organization/capabilities", { preHandler: authenticate }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, profile, wordpress, emailTool, verification] = await Promise.all([
      db.organization.get(), db.organizationProfile.get(), db.platformConnections.get("wordpress"),
      db.platformConnections.get("email_tool"), db.siteVerification.get(),
    ]);
    const [ent, configs] = await Promise.all([entitlementsFor(org), loadPlanConfigs()]);
    const [posts, emails] = await Promise.all([db.contentAssets.countSince(ent.periodStart, "posts"), db.contentAssets.countSince(ent.periodStart, "email_campaigns")]);
    const plan = ent.plan;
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
      planName: ent.config.name,
      limits: ent.config.limits,
      contentPacks: packPilot(req.auth!.organizationId, plan),
      features: Object.fromEntries((Object.keys(FEATURE_LABELS) as Feature[]).map((id) => [id, { label: FEATURE_LABELS[id], minPlan: lowestPlanWith(id, configs), included: ent.features[id] }])),
      // Monthly counters reset on the billing date (handoff section 3).
      content: {
        used: posts, allowance: ent.config.limits.socialPosts,
        emailCampaigns: { used: emails, allowance: ent.config.limits.emailCampaigns },
        periodStart: ent.periodStart.toISOString(), resetsAt: ent.periodEnd.toISOString(), generation,
      },
      connections: { wordpress: wordpress?.status === "connected", emailTool: emailTool?.status === "connected" },
      research: { requestsAvailable: researchRequestsAvailable },
      site: { configured: !!profile?.websiteUrl, verified, wordpressMatches },
      services: {
        email: !!(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()),
        credentialStorage: Buffer.from(process.env.CREDENTIAL_ENCRYPTION_KEY ?? "", "base64").length === 32,
      },
    };
    return { ...capabilities, workflows: workflowReadiness({ ...capabilities, features: ent.features }) };
  });

  // Public: the live plan table for the pricing page (names, prices, badge, limits).
  app.get("/plans", async () => {
    const configs = await loadPlanConfigs();
    return { plans: Object.values(configs) };
  });
}
