import { rawDb, schema } from "@sector/db";
import {
  DEFAULT_PLAN_CONFIGS, PLANS, billingPeriodEnd, billingPeriodStart, featureIncluded, normalizePlan, parsePlanLimits,
  type Feature, type Plan, type PlanConfig, type PlanConfigs,
} from "@sector/shared/plans";

// Plan names, prices and limits come from the plan_configs table, so operations can change them
// without a release. plan_configs is product configuration, not organization data, so reading it
// with rawDb is allowed (CLAUDE.md §3 covers tables with an organizationId). A missing or invalid
// row falls back to the default in packages/shared/src/plans.ts; it never grants more than that.

const CACHE_MS = 60_000;
let cached: { at: number; configs: PlanConfigs } | null = null;

export function clearPlanConfigCache(): void { cached = null; }

export async function loadPlanConfigs(now = Date.now()): Promise<PlanConfigs> {
  if (cached && now - cached.at < CACHE_MS) return cached.configs;
  const rows = await rawDb.select().from(schema.planConfigs);
  const configs = { ...DEFAULT_PLAN_CONFIGS } as Record<Plan, PlanConfig>;
  for (const row of rows) {
    if (!(PLANS as readonly string[]).includes(row.plan)) continue;
    const limits = parsePlanLimits(row.limits);
    if (!limits || !row.name.trim() || row.monthlyPrice < 0 || row.annualPrice < 0) continue;
    const plan = row.plan as Plan;
    configs[plan] = { plan, name: row.name, monthlyPrice: row.monthlyPrice, annualPrice: row.annualPrice, badge: row.badge, limits };
  }
  cached = { at: now, configs };
  return configs;
}

export interface Entitlements {
  plan: Plan;
  config: PlanConfig;
  features: Record<Feature, boolean>;
  /** The current billing month: monthly counters count from `periodStart` and reset at `periodEnd`. */
  periodStart: Date;
  periodEnd: Date;
}

export async function entitlementsFor(org: { plan: string; billingAnchorAt: Date | null } | null, now = new Date()): Promise<Entitlements> {
  const configs = await loadPlanConfigs(now.getTime());
  const plan = normalizePlan(org?.plan);
  const config = configs[plan];
  const features = Object.fromEntries(
    (["full_report", "wordpress_fix", "social_posts", "social_calendar", "email_campaigns", "email_tool", "monthly_report", "peer_comparison", "funder_report", "design_video", "team_invite"] as Feature[])
      .map((feature) => [feature, featureIncluded(config.limits, feature)]),
  ) as Record<Feature, boolean>;
  return { plan, config, features, periodStart: billingPeriodStart(org?.billingAnchorAt, now), periodEnd: billingPeriodEnd(org?.billingAnchorAt, now) };
}
