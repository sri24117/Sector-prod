import { registerCalendarRoutes } from "./routes/calendar.js";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { registerHealthRoutes } from "./routes/health.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerOrgAuditRoutes } from "./routes/org-audits.js";
import { registerRemediationRoutes } from "./routes/remediation.js";
import { registerAdGrantsRoutes } from "./routes/ad-grants.js";
import { registerContentRoutes } from "./routes/content.js";
import { registerContentPackRoutes } from "./routes/content-packs.js";
import type { LlmProvider } from "@sector/ai";
import type { GoogleAdsGateway } from "@sector/ad-grants";
import { registerAuthDecorators } from "./auth/middleware.js";
import { registerFunnelRoutes } from "./lib/funnel.js";
import { registerReportRoutes, type ReportQueue } from "./routes/reports.js";
import { registerMediaRoutes } from "./routes/media.js";
import { registerImpactRoutes } from "./routes/impact.js";
import { registerFcraReportRoutes } from "./routes/fcra-report.js";
import { registerResearchAuditRoutes, type ResearchQueue } from "./routes/research-audits.js";
import { bullReportQueue, enqueueReportJob } from "./lib/report-queue.js";
import { servedOverHttps, HSTS_HEADER } from "./lib/https.js";
import { registerPlanRequestRoutes } from "./routes/plan-requests.js";
import { registerInvitationRoutes } from "./routes/invitations.js";
import { registerCapabilitiesRoutes } from "./routes/capabilities.js";
import { registerAssistantRoutes } from "./routes/assistant.js";
import { registerCampaignRoutes } from "./routes/campaigns.js";
import type { PostizGateway } from "@sector/connectors";
import type { DeliveryStore } from "./lib/delivery-store.js";
import { registerCompetitorRoutes, type BrandInspector } from "./routes/competitors.js";
import { registerBillingRoutes } from "./routes/billing.js";
import type { RazorpayGateway } from "@sector/connectors";
import type { BillingConfig } from "./lib/billing.js";
import { registerPlatformAdminRoutes } from "./routes/platform-admin.js";

// Single place the server is assembled, so tests exercise the exact production wiring.
export async function buildApp(opts: { logger?: boolean; adsGateway?: GoogleAdsGateway; llmProvider?: LlmProvider; reportQueue?: ReportQueue; researchQueue?: ResearchQueue; postiz?: PostizGateway; deliveries?: DeliveryStore; brandInspector?: BrandInspector; razorpay?: RazorpayGateway; billingConfig?: BillingConfig } = {}): Promise<FastifyInstance> {
  // TRUST_PROXY: comma-separated proxy IPs/CIDRs whose X-Forwarded-For is believed (per-client
  // rate limits behind Caddy). Unset = trust nothing; only set it where the API is unreachable except via the proxy.
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: process.env.TRUST_PROXY || false });
  // credentials:true + explicit origin: required for the session cookie. web and api are
  // same-site, so SameSite=Lax on the cookie is enough (see auth/session.ts).
  await app.register(cors, { origin: process.env.APP_URL ?? "http://localhost:3000", credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  // HSTS: once a browser has seen the API over https, it stops making plain-http requests to it (session cookie included).
  if (servedOverHttps()) app.addHook("onSend", async (_request, reply) => { reply.header("strict-transport-security", HSTS_HEADER); });
  // Unhandled errors: full detail goes to the server log only. A 5xx body must never echo
  // internals (a bad DATABASE_URL once leaked Postgres's own error text via /auth/login).
  // Deliberate 4xx errors (validation, rate limit) keep Fastify's default response.
  app.setErrorHandler((err: FastifyError, request, reply) => {
    if (err.statusCode && err.statusCode < 500) return reply.send(err);
    request.log.error({ err }, "unhandled error");
    return reply.status(500).send({ error: "server_error", message: "Something went wrong. Please try again." });
  });
  registerAuthDecorators(app);
  await registerHealthRoutes(app);
  await registerAuditRoutes(app);
  await registerFunnelRoutes(app);
  await registerPlanRequestRoutes(app);
  await registerBillingRoutes(app, { gateway: opts.razorpay, config: opts.billingConfig });
  await registerAuthRoutes(app);
  await registerOrgAuditRoutes(app);
  await registerRemediationRoutes(app);
  await registerAdGrantsRoutes(app, opts.adsGateway);
  await registerContentRoutes(app, opts.llmProvider);
  await registerContentPackRoutes(app);
  await registerCalendarRoutes(app);
  const reportQueue = opts.reportQueue ?? bullReportQueue();
  await registerReportRoutes(app, reportQueue);
  await registerMediaRoutes(app);
  await registerImpactRoutes(app, reportQueue);
  await registerFcraReportRoutes(app);
  await registerInvitationRoutes(app);
  const researchQueue = opts.researchQueue ?? (process.env.ENABLE_RESEARCH_SCANS === "true" ? {add: (job: {auditId: string; organizationId: string}) => enqueueReportJob("research-audit", job, "research-" + job.auditId)} : undefined);
  await registerCapabilitiesRoutes(app, !!opts.llmProvider, !!researchQueue);
  await registerAssistantRoutes(app);
  await registerCampaignRoutes(app, opts);
  await registerCompetitorRoutes(app, opts.brandInspector);
  await registerResearchAuditRoutes(app, researchQueue);
  await registerPlatformAdminRoutes(app);
  return app;
}
