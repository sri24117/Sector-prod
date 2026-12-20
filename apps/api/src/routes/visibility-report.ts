import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { authenticate } from "../auth/middleware.js";
import { denyUnlessFeature } from "../auth/plan.js";
import { entitlementsFor } from "../lib/plan-config.js";

// The shareable visibility report (pricing handoff): monthly on Growth ("Monthly visibility report
// you can share with your board or funders") and quarterly on Pro ("Funder-ready visibility report
// every quarter"). Built on request from this organization's own saved data; nothing is stored and
// nothing is sent anywhere. The web page prints it to PDF. Every query is scopedDb (CLAUDE.md §3).

const IST = 330 * 60_000;
/** The calendar quarter (Jan-Mar, Apr-Jun, ...) that contains `now`, in Asia/Kolkata. */
function quarter(now: Date): { from: Date; to: Date } {
  const ist = new Date(now.getTime() + IST);
  const q = Math.floor(ist.getUTCMonth() / 3) * 3;
  return { from: new Date(Date.UTC(ist.getUTCFullYear(), q, 1) - IST), to: new Date(Date.UTC(ist.getUTCFullYear(), q + 3, 1) - IST) };
}

export async function registerVisibilityReportRoutes(app: FastifyInstance): Promise<void> {
  app.get("/visibility-report", { preHandler: authenticate }, async (req, reply) => {
    const input = z.object({ period: z.enum(["month", "quarter"]).default("month") }).safeParse(req.query ?? {});
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Choose a month or a quarter." });
    const period = input.data.period;
    if (await denyUnlessFeature(req, reply, period === "quarter" ? "funder_report" : "monthly_report")) return reply;
    const db = scopedDb(req.auth!.organizationId);
    const [org, profile, audits, assets] = await Promise.all([db.organization.get(), db.organizationProfile.get(), db.audits.list(), db.contentAssets.list()]);
    const now = new Date();
    const ent = await entitlementsFor(org, now);
    const range = period === "quarter" ? quarter(now) : { from: ent.periodStart, to: ent.periodEnd };
    const inRange = (at: Date) => at >= range.from && at < range.to;

    // audits come newest first. The starting point is the last check before the period began.
    const during = audits.filter((a) => inRange(a.createdAt));
    const before = audits.find((a) => a.createdAt < range.from) ?? null;
    const latest = during[0] ?? null;
    const latestFindings = latest ? await db.findings.listByAudit(latest.id) : [];
    const made = assets.filter((a) => inRange(a.createdAt));
    const approved = (kind: "posts" | "email") => made.filter((a) => (kind === "email") === (a.kind === "email_campaign") && a.status !== "draft").length;

    return {
      organizationName: org?.name ?? "",
      period, from: range.from.toISOString(), to: range.to.toISOString(), generatedAt: now.toISOString(),
      website: profile?.websiteUrl ?? null,
      score: {
        latest: latest ? { score: latest.score, at: latest.createdAt.toISOString() } : null,
        start: before ? { score: before.score, at: before.createdAt.toISOString() } : null,
        history: during.slice().reverse().map((a) => ({ score: a.score, at: a.createdAt.toISOString() })),
        checksPassed: latestFindings.filter((f) => f.passed).length,
        checksTotal: latestFindings.length,
        toFix: latestFindings.filter((f) => !f.passed).sort((a, b) => b.weight - a.weight).map((f) => f.checkId),
      },
      funderTrust: { latest: latest?.funderTrust ?? null, start: before?.funderTrust ?? null },
      content: {
        postsDrafted: made.filter((a) => a.kind !== "email_campaign").length, postsApproved: approved("posts"),
        emailCampaignsDrafted: made.filter((a) => a.kind === "email_campaign").length, emailCampaignsApproved: approved("email"),
        emailDraftsInTool: await db.emailCampaignHandoffs.countBetween(range.from, range.to),
      },
      // Self-declared by the NGO. Only FCRA can carry SEctOr's confirmation.
      registration: period === "quarter" ? {
        panNumber: profile?.panNumber ?? null, section12ANumber: profile?.section12ANumber ?? null, section80GNumber: profile?.section80GNumber ?? null,
        fcraRegistrationNo: profile?.fcraRegistrationNo ?? null, fcraConfirmed: !!profile?.fcraConfirmedAt,
      } : null,
    };
  });
}
