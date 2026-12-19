import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { platformAdmin } from "@sector/db";
import { authenticate } from "../auth/middleware.js";
import { requirePlatformAdmin } from "../auth/platform-admin.js";
import { DEFAULT_RANKING_CONFIG, rankNgos, scoreNgo, type NgoSignals } from "../lib/ngo-ranking.js";

// Platform-admin panel API (docs/plans/feature-spec-platform-admin-ngo-ranking.md).
// Cross-organization and read-only. Every route: authenticate -> requirePlatformAdmin (logged).

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const isoMonth = (d: Date) => d.toISOString().slice(0, 7);

// CSR companies also sign up; they are the buyers of the shortlist, not candidates on it.
const RANKED_ORG_TYPES = ["ngo", "foundation", "social_enterprise"];

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  includeThin: z.enum(["true", "false"]).default("true"),
});

async function loadSignals(orgs: { id: string; name: string }[], now: Date, windowDays: number): Promise<NgoSignals[]> {
  const ids = orgs.map((o) => o.id);
  if (ids.length === 0) return [];
  const since = new Date(now.getTime() - windowDays * DAY);
  const [scores, latest, posts, impact] = await Promise.all([
    platformAdmin.auditScores(since, ids),
    platformAdmin.latestAuditScores(ids),
    platformAdmin.postingDays(isoDay(since), isoDay(now), ids),
    platformAdmin.impactMonths(isoMonth(since), ids),
  ]);
  const by = <T extends { organizationId: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.organizationId, [...(m.get(r.organizationId) ?? []), r]);
    return m;
  };
  const s = by(scores), l = by(latest), p = by(posts), i = by(impact);
  return orgs.map((o) => ({
    organizationId: o.id, name: o.name,
    scores: (s.get(o.id) ?? []).map((r) => ({ at: r.at, score: r.score })),
    latestScore: l.get(o.id)?.[0] ? { at: l.get(o.id)![0]!.at, score: l.get(o.id)![0]!.score } : null,
    postingDays: (p.get(o.id) ?? []).map((r) => r.day),
    impact: (i.get(o.id) ?? []).map((r) => ({ month: r.month, value: r.value })),
  }));
}

export async function registerPlatformAdminRoutes(app: FastifyInstance): Promise<void> {
  const gate = [authenticate, requirePlatformAdmin];
  const limits = { rateLimit: { max: 60, timeWindow: "1 minute" } };

  // The ranked list. Its top rows are the CSR shortlist.
  app.get("/admin/ngos", { preHandler: gate, config: limits }, async (req, reply) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return reply.status(400).send({ error: "invalid_input", message: "limit must be 1-500; includeThin true or false." });
    const now = new Date();
    const orgs = await platformAdmin.organizations({ orgTypes: RANKED_ORG_TYPES });
    const meta = new Map(orgs.map((o) => [o.id, o]));
    let ranked = rankNgos(await loadSignals(orgs, now, DEFAULT_RANKING_CONFIG.windowDays), now);
    if (q.data.includeThin === "false") ranked = ranked.filter((r) => !r.thinData && r.score !== null);
    return {
      generatedAt: now.toISOString(),
      config: DEFAULT_RANKING_CONFIG,
      impactAvailable: false, // flips when platformAdmin.impactMonths is wired to the impact tables
      total: ranked.length,
      ngos: ranked.slice(0, q.data.limit).map((r) => {
        const o = meta.get(r.organizationId)!;
        return { ...r, plan: o.plan, orgType: o.orgType, websiteUrl: o.websiteUrl, joinedAt: o.createdAt };
      }),
    };
  });

  // One NGO: trend lines and latest reports. A longer history than the ranking window.
  app.get("/admin/ngos/:id", { preHandler: gate, config: limits }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const org = await platformAdmin.organization(id);
    if (!org) return reply.status(404).send({ error: "not_found", message: "Organization not found." });
    const now = new Date();
    const historyStart = new Date(now.getTime() - 365 * DAY);
    const [signals] = await loadSignals([org], now, DEFAULT_RANKING_CONFIG.windowDays);
    const [scoreHistory, postHistory, impactHistory, reports, researchAudits] = await Promise.all([
      platformAdmin.auditScores(historyStart, [id]),
      platformAdmin.postingDays(isoDay(historyStart), isoDay(now), [id]),
      platformAdmin.impactMonths(isoMonth(historyStart), [id]),
      platformAdmin.recentReports(id),
      platformAdmin.recentResearchAudits(id),
    ]);
    const postsByMonth = new Map<string, number>();
    for (const p of postHistory) postsByMonth.set(p.day.slice(0, 7), (postsByMonth.get(p.day.slice(0, 7)) ?? 0) + 1);
    return {
      organization: org,
      ranking: scoreNgo(signals!, now),
      config: DEFAULT_RANKING_CONFIG,
      trends: {
        websiteScore: scoreHistory.map((r) => ({ at: r.at, score: r.score })),
        postsPerMonth: [...postsByMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count })),
        impact: impactHistory.map((r) => ({ month: r.month, value: r.value })),
      },
      reports,
      researchAudits,
    };
  });
}
