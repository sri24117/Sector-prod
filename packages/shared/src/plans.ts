// The one plan table, used by the API (enforcement) and the web app (pricing page, locked states).
// Source: "SEctOr Pricing Handoff", version 1 draft, 20 December 2026 (sections 2 and 3), with
// AI-drafted email campaigns kept and the Ad Grants add-on and estimate left out.
// These are the DEFAULTS. The live values sit in the plan_configs table (migration 0018), so
// prices and limits can change without a code release; the API loads that table and falls back
// to these values for a missing or invalid row. No imports on purpose, so the web app can load
// this file directly (`@sector/shared/plans`).

export const PLANS = ["free", "starter", "growth", "pro"] as const;
export type Plan = (typeof PLANS)[number];

// organizations.plan is plain text. Older names keep working, so existing organizations need no
// data change: the pilot names count as Growth, and the retired Max tier counts as Pro.
export const LEGACY_PLAN_ALIASES: Readonly<Record<string, Plan>> = { pilot: "growth", paid: "growth", max: "pro" };

/** Any stored plan value to a current plan. Unknown or missing values get no paid access. */
export function normalizePlan(raw: string | null | undefined): Plan {
  if (raw && (PLANS as readonly string[]).includes(raw)) return raw as Plan;
  return (raw && LEGACY_PLAN_ALIASES[raw]) || "free";
}

/** Invoices are monthly or annual. No card payments, no auto-renewal (handoff section 1). */
export type BillingCycle = "monthly" | "annual";
export const BILLING_CYCLES: readonly BillingCycle[] = ["monthly", "annual"];

export interface PlanLimits {
  /** Websites per organization. */
  designVideo: boolean;
  websites: number;
  /** Total seats: active members plus pending invites. The free check has no login (0). */
  teamMembers: number;
  /** "on_request" for the free check; paid plans get a fresh score every billing month. */
  scoreRefresh: "on_request" | "monthly";
  /** AI-drafted social posts a billing month. Manual drafts count too. */
  socialPosts: number;
  /** AI-drafted email campaigns a billing month. */
  emailCampaigns: number;
  socialCalendar: boolean;
  emailToolConnection: boolean;
  monthlyReport: boolean;
  peerComparison: boolean;
  quarterlyFunderReport: boolean;
  quarterlyReviewCall: boolean;
  /** Existing paid tools that the handoff keeps from Starter up. */
  fullReport: boolean;
  wordpressFix: boolean;
}

export interface PlanConfig {
  plan: Plan;
  name: string;
  /** Whole rupees, before 18% GST. */
  monthlyPrice: number;
  annualPrice: number;
  badge: string | null;
  limits: PlanLimits;
}

export type PlanConfigs = Readonly<Record<Plan, PlanConfig>>;

const NO_PAID_TOOLS = {
  designVideo: false, socialCalendar: false, emailToolConnection: false, monthlyReport: false, peerComparison: false,
  quarterlyFunderReport: false, quarterlyReviewCall: false,
} as const;

export const DEFAULT_PLAN_CONFIGS: PlanConfigs = {
  free: {
    plan: "free", name: "Visibility Check", monthlyPrice: 0, annualPrice: 0, badge: null,
    limits: { websites: 1, teamMembers: 0, scoreRefresh: "on_request", socialPosts: 0, emailCampaigns: 0, ...NO_PAID_TOOLS, fullReport: false, wordpressFix: false },
  },
  starter: {
    plan: "starter", name: "Starter", monthlyPrice: 1_499, annualPrice: 14_999, badge: null,
    limits: { websites: 1, teamMembers: 1, scoreRefresh: "monthly", socialPosts: 0, emailCampaigns: 0, ...NO_PAID_TOOLS, fullReport: true, wordpressFix: true },
  },
  growth: {
    plan: "growth", name: "Growth", monthlyPrice: 3_999, annualPrice: 39_999, badge: "Recommended",
    limits: {
      websites: 1, teamMembers: 3, scoreRefresh: "monthly", socialPosts: 15, emailCampaigns: 2,
      ...NO_PAID_TOOLS, socialCalendar: true, emailToolConnection: true, monthlyReport: true, fullReport: true, wordpressFix: true,
    },
  },
  pro: {
    plan: "pro", name: "Pro", monthlyPrice: 7_999, annualPrice: 79_999, badge: null,
    limits: {
      websites: 1, teamMembers: 10, scoreRefresh: "monthly", socialPosts: 40, emailCampaigns: 6,
      designVideo: true, socialCalendar: true, emailToolConnection: true, monthlyReport: true, peerComparison: true,
      quarterlyFunderReport: true, quarterlyReviewCall: true, fullReport: true, wordpressFix: true,
    },
  },
};

/**
 * Reads GET /plans. Null unless every plan has a name, real prices and valid limits: a page must never
 * fill a gap with a default price, because the invoice is made from the live one.
 */
export function plansFromResponse(body: unknown): PlanConfigs | null {
  const rows = (body as { plans?: unknown } | null)?.plans;
  if (!Array.isArray(rows)) return null;
  const price = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
  const found: Partial<Record<Plan, PlanConfig>> = {};
  for (const row of rows as Partial<PlanConfig>[]) {
    const limits = parsePlanLimits(row?.limits);
    if (!limits || !PLANS.includes(row.plan as Plan) || typeof row.name !== "string" || !row.name || !price(row.monthlyPrice) || !price(row.annualPrice)) continue;
    found[row.plan as Plan] = { plan: row.plan as Plan, name: row.name, monthlyPrice: row.monthlyPrice, annualPrice: row.annualPrice, badge: row.badge ?? null, limits };
  }
  return PLANS.every((p) => found[p]) ? (found as Record<Plan, PlanConfig>) : null;
}

/** Plan names as shown in the workspace. The free tier's public name is "Visibility Check". */
export const PLAN_NAMES: Readonly<Record<Plan, string>> = { free: "Free", starter: "Starter", growth: "Growth", pro: "Pro" };

export function planPrice(plan: Plan, cycle: BillingCycle, configs: PlanConfigs = DEFAULT_PLAN_CONFIGS): number {
  return cycle === "annual" ? configs[plan].annualPrice : configs[plan].monthlyPrice;
}
/** Only paid plans can be invoiced, monthly or annually. */
export function isPlanBillingCycle(plan: Plan, cycle: string): cycle is BillingCycle {
  return plan !== "free" && (BILLING_CYCLES as readonly string[]).includes(cycle);
}

// Gated tools. Each maps to one limit in the table above, so a gate can never disagree with the
// limit it enforces.
export type Feature =
  | "full_report" | "wordpress_fix" | "social_posts" | "social_calendar" | "email_campaigns"
  | "email_tool" | "monthly_report" | "peer_comparison" | "funder_report" | "team_invite" | "design_video";

export const FEATURE_LABELS: Readonly<Record<Feature, string>> = {
  full_report: "The full website report",
  wordpress_fix: "The WordPress fix with restore",
  social_posts: "AI-drafted posts",
  social_calendar: "The social media calendar",
  email_campaigns: "AI-drafted email campaigns",
  email_tool: "Connecting your email tool",
  monthly_report: "The monthly shareable report",
  peer_comparison: "Peer NGO comparison",
  funder_report: "The quarterly funder-ready report",
  design_video: "Design and video production",
  team_invite: "Team invitations",
};

export function featureIncluded(limits: PlanLimits, feature: Feature): boolean {
  switch (feature) {
    case "full_report": return limits.fullReport;
    case "wordpress_fix": return limits.wordpressFix;
    case "social_posts": return limits.socialPosts > 0;
    case "social_calendar": return limits.socialCalendar;
    case "email_campaigns": return limits.emailCampaigns > 0;
    case "email_tool": return limits.emailToolConnection;
    case "monthly_report": return limits.monthlyReport;
    case "peer_comparison": return limits.peerComparison;
    case "funder_report": return limits.quarterlyFunderReport;
    case "design_video": return limits.designVideo;
    case "team_invite": return limits.teamMembers > 1;
  }
}

export function hasFeature(rawPlan: string | null | undefined, feature: Feature, configs: PlanConfigs = DEFAULT_PLAN_CONFIGS): boolean {
  return featureIncluded(configs[normalizePlan(rawPlan)].limits, feature);
}

/** The cheapest plan that includes a feature, or null when no plan does. */
export function lowestPlanWith(feature: Feature, configs: PlanConfigs = DEFAULT_PLAN_CONFIGS): Plan | null {
  return PLANS.find((plan) => featureIncluded(configs[plan].limits, feature)) ?? null;
}

/** Plain-language refusal naming the plan that is needed. */
export function planRequiredMessage(feature: Feature, configs: PlanConfigs = DEFAULT_PLAN_CONFIGS): string {
  const plan = lowestPlanWith(feature, configs);
  if (!plan) return `${FEATURE_LABELS[feature]} is not part of any plan right now.`;
  return `${FEATURE_LABELS[feature]} comes with the ${configs[plan].name} plan. Ask us for an invoice to move up.`;
}

/** The message shown when a monthly draft limit is reached (handoff section 3). */
export function limitReachedMessage(resetsAt: Date): string {
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" }).format(resetsAt);
  return `You've used this month's drafts. They reset on ${date}, or move up a plan.`;
}

export const FULL_REPORT_TOTAL: Readonly<Record<Plan, number | null>> = { free: 0, starter: 3, growth: null, pro: null };

// Days a lapsed monthly or annual plan keeps working while ops chases the renewal invoice.
export const PLAN_GRACE_DAYS = 7;

/** When a paid term stops counting: one month or one year after payment, plus grace. Starter (one-time) has no end date. */
export function planTermEnd(cycle: BillingCycle | "one_time", paidAt: Date): Date | null {
  if (cycle === "one_time") return null;
  const end = new Date(paidAt);
  if (cycle === "monthly") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCFullYear(end.getUTCFullYear() + 1);
  return new Date(end.getTime() + PLAN_GRACE_DAYS * 86_400_000);
}

export function planRank(plan: Plan): number { return PLANS.indexOf(plan); }

// ---- Billing months ----
// Unused drafts do not roll over: counters reset on each billing date. The billing date is the
// day of the month the plan was activated (organizations.billing_anchor_at), in Asia/Kolkata.
// A month without that day resets on its last day. With no anchor (older organizations), the
// counter resets on the 1st, as before.

const IST_OFFSET_MS = 330 * 60_000;

function istParts(at: Date): { y: number; m: number; d: number } {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return { y: ist.getUTCFullYear(), m: ist.getUTCMonth(), d: ist.getUTCDate() };
}
function istMidnight(y: number, m: number, day: number): Date {
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, lastDay)) - IST_OFFSET_MS);
}

/** Start of the current billing month, as a UTC instant. */
export function billingPeriodStart(anchor: Date | null | undefined, now: Date = new Date()): Date {
  const anchorDay = anchor ? istParts(anchor).d : 1;
  const { y, m } = istParts(now);
  const thisMonth = istMidnight(y, m, anchorDay);
  return thisMonth.getTime() <= now.getTime() ? thisMonth : istMidnight(y, m - 1, anchorDay);
}

/** When the current billing month ends and counters reset, as a UTC instant. */
export function billingPeriodEnd(anchor: Date | null | undefined, now: Date = new Date()): Date {
  const anchorDay = anchor ? istParts(anchor).d : 1;
  const start = istParts(billingPeriodStart(anchor, now));
  return istMidnight(start.y, start.m + 1, anchorDay);
}

/** What ops may pass to `set-plan`: the current plans plus the legacy names. */
export const SETTABLE_PLANS: readonly string[] = [...PLANS, ...Object.keys(LEGACY_PLAN_ALIASES)];

/** Validate a stored plan_configs row's limits. Returns null when anything is missing or wrong. */
export function parsePlanLimits(raw: unknown): PlanLimits | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const count = (k: string) => typeof v[k] === "number" && Number.isInteger(v[k]) && (v[k] as number) >= 0;
  const flag = (k: string) => typeof v[k] === "boolean";
  const counts = ["websites", "teamMembers", "socialPosts", "emailCampaigns"];
  const flags = ["designVideo", "socialCalendar", "emailToolConnection", "monthlyReport", "peerComparison", "quarterlyFunderReport", "quarterlyReviewCall", "fullReport", "wordpressFix"];
  if (!counts.every(count) || !flags.every(flag) || (v.scoreRefresh !== "on_request" && v.scoreRefresh !== "monthly")) return null;
  return Object.fromEntries([...counts, ...flags, "scoreRefresh"].map((k) => [k, v[k]])) as unknown as PlanLimits;
}
