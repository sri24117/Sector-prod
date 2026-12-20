import { planInForce, rawDb, schema, scopedDb } from "@sector/db";
import { runAudit } from "@sector/crawler";
import { DEFAULT_PLAN_CONFIGS, billingPeriodStart, normalizePlan, parsePlanLimits, type PlanLimits } from "@sector/shared/plans";

// Monthly visibility score (pricing handoff section 3: paid plans refresh the score monthly).
// A daily sweep re-checks each paid organization's own website once per billing month, so its
// score and funder trust check can be tracked month to month. Like the report worker, enumerating
// organizations is a SYSTEM job; everything after that goes through scopedDb (CLAUDE.md §3).

/** True when the plan refreshes monthly and no audit has run since this billing month began. */
export function dueForRefresh(limits: PlanLimits, lastAuditAt: Date | null, anchor: Date | null, now: Date): boolean {
  if (limits.scoreRefresh !== "monthly") return false;
  return !lastAuditAt || lastAuditAt.getTime() < billingPeriodStart(anchor, now).getTime();
}

async function limitsByPlan(): Promise<Record<string, PlanLimits>> {
  const out: Record<string, PlanLimits> = Object.fromEntries(Object.values(DEFAULT_PLAN_CONFIGS).map((c) => [c.plan, c.limits]));
  for (const row of await rawDb.select().from(schema.planConfigs)) {
    const limits = parsePlanLimits(row.limits);
    if (limits) out[row.plan] = limits;
  }
  return out;
}

export async function runMonthlyRefresh(now = new Date(), audit: typeof runAudit = runAudit): Promise<{ refreshed: number; failed: number }> {
  const limits = await limitsByPlan();
  const orgs = (await rawDb.select().from(schema.organizations)).filter((org) => !org.readOnlyDemo);
  let refreshed = 0, failed = 0;
  for (const org of orgs) {
    const planLimits = limits[normalizePlan(planInForce(org, now).plan)]!;
    if (planLimits.scoreRefresh !== "monthly") continue;
    const db = scopedDb(org.id);
    const [profile, last] = await Promise.all([db.organizationProfile.get(), db.audits.latest()]);
    if (!profile?.websiteUrl || !dueForRefresh(planLimits, last?.createdAt ?? null, org.billingAnchorAt, now)) continue;
    try {
      const result = await audit(profile.websiteUrl, { signal: AbortSignal.timeout(30_000) });
      await db.audits.create({ url: result.url, score: result.score, runAt: new Date(result.runAt), checks: result.checks, funderTrust: result.funderTrust });
      refreshed++;
    } catch (err) {
      failed++; // one organization's failure never blocks the others
      console.error(`monthly refresh failed for ${org.id}:`, err instanceof Error ? err.message : String(err));
    }
  }
  return { refreshed, failed };
}
