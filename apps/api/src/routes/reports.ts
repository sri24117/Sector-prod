import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb, schema } from "@sector/db";
import { authenticate, requireRole, logSecurityEvent } from "../auth/middleware.js";
import { normalizeUrl } from "./audit.js";
import { requireFeature } from "../auth/plan.js";
import { siteHost, instructions, wordpressMatches, metaTagMatches, dnsMatches } from "../lib/site-verification.js";
import { entitlementsFor } from "../lib/plan-config.js";
import { normalizePlan, PLAN_NAMES, FULL_REPORT_TOTAL } from "@sector/shared/plans";

// Full report (docs/superpowers/specs/2026-10-04-full-report-design.md):
// website ownership, the organization's website, and paid reports. Every query
// goes through scopedDb(request.auth.organizationId).

// kind "impact" = an impact or donor report (routes/impact.ts); absent = a website report. Same queue, one worker.
export interface ReportQueue { add(job: { reportId: string; organizationId: string; kind?: "impact" }): Promise<void> }

const DAILY_LIMIT = 10;
// Reports are self-contained HTML built by the worker: no scripts, only inline styles and data: images.
const REPORT_CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox";

export async function registerReportRoutes(app: FastifyInstance, queue: ReportQueue): Promise<void> {
  const write = [authenticate, requireRole(["owner", "staff"])];

  // View organization details and statutory profile (Screen A16).
  app.get("/organization/profile", { preHandler: authenticate }, async (req, reply) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, profile] = await Promise.all([db.organization.get(), db.organizationProfile.get()]);
    if (!org) return reply.status(404).send({ error: "not_found", message: "Organization not found." });
    return {
      organizationId: org.id,
      name: org.name,
      plan: org.plan,
      orgType: profile?.orgType ?? null,
      websiteUrl: profile?.websiteUrl ?? null,
      panNumber: profile?.panNumber ?? null,
      section12ANumber: profile?.section12ANumber ?? null,
      section80GNumber: profile?.section80GNumber ?? null,
      fcraSelfDeclared: profile?.fcraSelfDeclared ?? false,
      fcraRegistrationNo: profile?.fcraRegistrationNo ?? null,
      fcraConfirmedAt: profile?.fcraConfirmedAt ?? null,
      csr1RegistrationNo: profile?.csr1RegistrationNo ?? null,
    };
  });

  // View organization plan details and content usage meter (Screen A17).
  app.get("/organization/plan", { preHandler: authenticate }, async (req, reply) => {
    const db = scopedDb(req.auth!.organizationId);
    const org = await db.organization.get();
    if (!org) return reply.status(404).send({ error: "not_found", message: "Organization not found." });

    const ent = await entitlementsFor(org);
    const [posts, emails, fullReportsUsed] = await Promise.all([db.contentAssets.countSince(ent.periodStart, "posts"), db.contentAssets.countSince(ent.periodStart, "email_campaigns"), db.reports.countUsed()]);

    return {
      organizationId: org.id,
      organizationName: org.name,
      plan: ent.plan,
      planName: ent.config.name,
      limits: ent.config.limits,
      contentAllowance: ent.config.limits.socialPosts,
      contentUsedThisMonth: posts,
      emailCampaignAllowance: ent.config.limits.emailCampaigns,
      emailCampaignsUsedThisMonth: emails,
      periodStart: ent.periodStart.toISOString(),
      resetDate: ent.periodEnd.toISOString(),
      // A lapsed paid term reads as Free above; these say which plan lapsed and when.
      planExpiresAt: org.planExpiresAt?.toISOString() ?? null,
      expiredPlan: org.planExpired ? PLAN_NAMES[normalizePlan(org.storedPlan)] : null,
      // Over the life of the account, not a month. Null means no limit.
      fullReportAllowance: FULL_REPORT_TOTAL[ent.plan],
      fullReportsUsed,
      createdAt: org.createdAt.toISOString(),
      updatedAt: org.updatedAt.toISOString(),
    };
  });

  // Edit organization details, website, and statutory fields (Screen A16).
  // fcraConfirmedAt is never editable through API routes (internal ops only).
  app.patch("/organization/profile", { preHandler: write }, async (req, reply) => {
    const p = z.object({
      name: z.string().trim().min(2).max(200).optional(),
      orgType: z.string().max(50).nullable().optional(),
      websiteUrl: z.string().max(500).nullable().optional(),
      panNumber: z.string().max(30).nullable().optional(),
      section12ANumber: z.string().max(50).nullable().optional(),
      section80GNumber: z.string().max(50).nullable().optional(),
      fcraSelfDeclared: z.boolean().optional(),
      fcraRegistrationNo: z.string().max(50).nullable().optional(),
      csr1RegistrationNo: z.string().max(50).nullable().optional(),
    }).safeParse(req.body);

    if (!p.success) {
      return reply.status(400).send({ error: "invalid_input", message: "Please check the profile details you entered." });
    }

    const { name, ...profileFields } = p.data;
    const db = scopedDb(req.auth!.organizationId);

    const updates: Partial<Omit<typeof schema.organizationProfiles.$inferInsert, "id" | "organizationId">> = {};
    if (profileFields.orgType !== undefined) updates.orgType = profileFields.orgType;
    if (profileFields.panNumber !== undefined) updates.panNumber = profileFields.panNumber?.trim() || null;
    if (profileFields.section12ANumber !== undefined) updates.section12ANumber = profileFields.section12ANumber?.trim() || null;
    if (profileFields.section80GNumber !== undefined) updates.section80GNumber = profileFields.section80GNumber?.trim() || null;
    if (profileFields.fcraSelfDeclared !== undefined) updates.fcraSelfDeclared = profileFields.fcraSelfDeclared;
    if (profileFields.fcraRegistrationNo !== undefined) updates.fcraRegistrationNo = profileFields.fcraRegistrationNo?.trim() || null;
    if (profileFields.csr1RegistrationNo !== undefined) updates.csr1RegistrationNo = profileFields.csr1RegistrationNo?.trim() || null;

    if (profileFields.websiteUrl !== undefined) {
      const trimmed = profileFields.websiteUrl ? profileFields.websiteUrl.trim() : "";
      const url = trimmed ? normalizeUrl(trimmed) : null;
      if (trimmed && !url) {
        return reply.status(400).send({ error: "invalid_input", message: "Enter a valid website address, for example yourorganization.org." });
      }
      // Starter covers one website (docs/plans/starter-audit-offer-2026-12-17.md). Once it is verified, moving
      // to another host goes through SEctOr; ops unlock it by deleting the organization's site_verifications row.
      const [org, verification] = await Promise.all([db.organization.get(), db.siteVerification.get()]);
      let newHost: string | null = null;
      try { newHost = url ? siteHost(url) : null; } catch { newHost = null; }
      if (normalizePlan(org?.plan) === "starter" && verification?.verifiedAt && newHost !== verification.host) {
        return reply.status(409).send({ error: "website_locked", message: "Starter covers one website, and yours is already verified. Contact SEctOr to change it." });
      }
      updates.websiteUrl = url;
    }

    // No writes until every field is validated; commit the name and profile together.
    await db.organizationProfile.save(name, updates);

    const [updatedOrg, updatedProfile] = await Promise.all([db.organization.get(), db.organizationProfile.get()]);
    return {
      organizationId: updatedOrg!.id,
      name: updatedOrg!.name,
      plan: updatedOrg!.plan,
      orgType: updatedProfile?.orgType ?? null,
      websiteUrl: updatedProfile?.websiteUrl ?? null,
      panNumber: updatedProfile?.panNumber ?? null,
      section12ANumber: updatedProfile?.section12ANumber ?? null,
      section80GNumber: updatedProfile?.section80GNumber ?? null,
      fcraSelfDeclared: updatedProfile?.fcraSelfDeclared ?? false,
      fcraRegistrationNo: updatedProfile?.fcraRegistrationNo ?? null,
      fcraConfirmedAt: updatedProfile?.fcraConfirmedAt ?? null,
      csr1RegistrationNo: updatedProfile?.csr1RegistrationNo ?? null,
    };
  });

  async function ownSite(organizationId: string) {
    const profile = await scopedDb(organizationId).organizationProfile.get();
    if (!profile?.websiteUrl) return null;
    try { return { url: profile.websiteUrl, host: siteHost(profile.websiteUrl) }; } catch { return null; }
  }

  app.get("/site-verification", { preHandler: authenticate }, async (req, reply) => {
    const site = await ownSite(req.auth!.organizationId);
    if (!site) return reply.status(409).send({ error: "no_website", message: "Add your website first." });
    const row = await scopedDb(req.auth!.organizationId).siteVerification.ensure(site.host);
    return { host: row.host, token: row.token, verified: !!row.verifiedAt, method: row.method, verifiedAt: row.verifiedAt, ...instructions(row.token, row.host) };
  });

  app.post("/site-verification/check", { preHandler: write, config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const auth = req.auth!; const db = scopedDb(auth.organizationId);
    const site = await ownSite(auth.organizationId);
    if (!site) return reply.status(409).send({ error: "no_website", message: "Add your website first." });
    const row = await db.siteVerification.ensure(site.host);
    if (row.verifiedAt) return { verified: true, method: row.method, host: row.host };
    const conn = await db.platformConnections.get("wordpress");
    const method = wordpressMatches(conn?.siteUrl, site.host) ? "wordpress"
      : (await metaTagMatches(site.url, row.token)) ? "meta"
      : (await dnsMatches(site.host, row.token)) ? "dns" : null;
    if (!method) {
      await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "site_verification_failed", result: "denied", detail: site.host });
      return reply.status(400).send({ error: "not_verified", message: "We could not find the verification code yet. Check it is on your homepage or in your DNS, then try again. DNS changes can take up to an hour." });
    }
    await db.siteVerification.markVerified(method);
    await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "site_verified", result: "success", detail: `${site.host} via ${method}` });
    return { verified: true, method, host: site.host };
  });

  app.post("/reports", { preHandler: [...write, requireFeature("full_report")], config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const auth = req.auth!; const db = scopedDb(auth.organizationId);
    const site = await ownSite(auth.organizationId);
    const verification = await db.siteVerification.get();
    if (!site || !verification?.verifiedAt || verification.host !== site.host) {
      return reply.status(403).send({ error: "site_not_verified", message: "Verify that you own your website first." });
    }
    const plan = normalizePlan((await db.organization.get())?.plan);
    const totalLimit = FULL_REPORT_TOTAL[plan];
    const admission = await db.reports.admit({ siteUrl: site.url, createdBy: auth.userId }, DAILY_LIMIT, totalLimit);
    if (admission.error === "report_in_progress") return reply.status(409).send({ error: admission.error, message: "A report is already being prepared." });
    if (admission.error === "daily_limit") return reply.status(429).send({ error: admission.error, message: `You can create up to ${DAILY_LIMIT} reports a day.` });
    if (admission.error === "plan_report_limit") return reply.status(403).send({ error: admission.error, message: `Your ${PLAN_NAMES[plan]} plan includes ${totalLimit} full reports, and you have used them. Contact SEctOr to move to Growth.` });
    const report = admission.report!;
    try {
      await queue.add({ reportId: report.id, organizationId: auth.organizationId });
    } catch (err) {
      req.log.error({ err }, "could not queue report");
      await db.reports.update(report.id, { status: "failed", error: "Could not start the report. Try again in a few minutes.", finishedAt: new Date() });
      return reply.status(503).send({ error: "queue_unavailable", message: "Could not start the report. Try again in a few minutes." });
    }
    return reply.status(202).send(report);
  });

  app.get("/reports", { preHandler: authenticate }, async (req) => scopedDb(req.auth!.organizationId).reports.list());

  app.get("/reports/:id", { preHandler: authenticate }, async (req, reply) =>
    (await scopedDb(req.auth!.organizationId).reports.findById((req.params as { id: string }).id)) ?? reply.status(404).send({ error: "not_found", message: "Report not found." }));

  app.get("/reports/:id/html", { preHandler: authenticate }, async (req, reply) => {
    const html = await scopedDb(req.auth!.organizationId).reports.html((req.params as { id: string }).id);
    if (!html) return reply.status(404).send({ error: "not_found", message: "Report not found." });
    return reply.header("content-security-policy", REPORT_CSP).header("x-content-type-options", "nosniff").header("cache-control", "private, no-store").type("text/html; charset=utf-8").send(html);
  });

  app.get("/reports/:id/pdf", { preHandler: authenticate }, async (req, reply) => {
    const row = await scopedDb(req.auth!.organizationId).reports.pdf((req.params as { id: string }).id);
    if (!row?.pdf) return reply.status(404).send({ error: "not_found", message: "Report not found." });
    let host = "site"; try { host = siteHost(row.siteUrl); } catch { /* keep default */ }
    const name = `sector-report-${host}-${row.createdAt.toISOString().slice(0, 10)}.pdf`.replace(/[^a-zA-Z0-9.-]/g, "-");
    return reply.header("content-disposition", `attachment; filename="${name}"`).header("cache-control", "private, no-store").type("application/pdf").send(row.pdf);
  });
}
