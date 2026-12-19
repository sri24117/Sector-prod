// The one plan/tier table, used by the API (enforcement) and the web app (locked states).
// Product scope and pricing: docs/product/product.md "Pricing and plans". No imports on purpose,
// so the web app can load this file directly (`@sector/shared/plans`).

export const PLANS = ["free", "starter", "growth", "pro", "max"] as const;
export type Plan = (typeof PLANS)[number];

// organizations.plan is plain text. These older names keep working as Growth, so existing
// organizations need no data change.
export const LEGACY_PLAN_ALIASES: Readonly<Record<string, Plan>> = { pilot: "growth", paid: "growth" };

/** Any stored plan value to a current plan. Unknown or missing values get no paid access. */
export function normalizePlan(raw: string | null | undefined): Plan {
  if (raw && (PLANS as readonly string[]).includes(raw)) return raw as Plan;
  return (raw && LEGACY_PLAN_ALIASES[raw]) || "free";
}

export const PLAN_NAMES: Readonly<Record<Plan, string>> = { free: "Free", starter: "Starter", growth: "Growth", pro: "Pro", max: "Max" };

// Confirmed INR prices from docs/product/product.md (2026-10-28). Keeping
// these beside the entitlement table prevents the public pricing page, the
// signed-in plan page and transactional email from drifting apart.
export type BillingCycle = "one_time" | "monthly" | "annual";
// Null means that cadence cannot be purchased. Starter never renews.
export const PLAN_PRICES: Readonly<Record<Plan, { one_time: number | null; monthly: number | null; annual: number | null }>> = {
  free: { one_time: 0, monthly: 0, annual: 0 },
  starter: { one_time: 1_999, monthly: null, annual: null },
  growth: { one_time: null, monthly: 5_999, annual: 53_999 },
  pro: { one_time: null, monthly: 12_999, annual: 116_999 },
  max: { one_time: null, monthly: 21_999, annual: 197_999 },
};

export const STARTER_CREDIT_DAYS = 30;
export const STARTER_CREDIT_AMOUNT = 1_999;
export function planPrice(plan: Plan, cycle: BillingCycle): number | null { return PLAN_PRICES[plan][cycle]; }
export function isPlanBillingCycle(plan: Plan, cycle: BillingCycle): boolean {
  return plan !== "free" && planPrice(plan, cycle) !== null;
}

export type Feature = "full_report" | "wordpress_fix" | "content" | "research_report" | "team_invite" | "ad_grants" | "distribution" | "design_video";

// The lowest plan that includes each feature. Higher plans include everything below them.
export const FEATURES: Readonly<Record<Feature, { label: string; minPlan: Plan }>> = {
  full_report: { label: "The full report", minPlan: "starter" },
  wordpress_fix: { label: "WordPress organization structured-data fix and restore", minPlan: "starter" },
  content: { label: "Brand kit, consent records and content drafting", minPlan: "growth" },
  research_report: { label: "Website research report", minPlan: "growth" },
  team_invite: { label: "Team invitations", minPlan: "growth" },
  ad_grants: { label: "Ad Grants monitoring", minPlan: "max" },
  distribution: { label: "Assisted Postiz distribution", minPlan: "pro" },
  // Build plan 2026-12-19 section 3. The library exists (Figma template fill, FFmpeg video); routes and storage are not built yet.
  design_video: { label: "Design and video production", minPlan: "pro" },
};

// Total team seats (active members + pending invites); null = no cap.
export const INVITE_SEAT_LIMIT: Readonly<Record<Plan, number | null>> = { free: 0, starter: 0, growth: 3, pro: null, max: null };

// Generated pieces of content a month; null = no cap.
// TODO(founder): the Pro and Max allowances are undecided until real AI cost is known. Do not guess.
export const CONTENT_ALLOWANCE: Readonly<Record<Plan, number | null>> = { free: 0, starter: 0, growth: 15, pro: null, max: null };

// Full reports an organization may create in total on each plan; null = no lifetime cap (the
// daily limit in routes/reports.ts still applies). Starter is a single ₹1,999 purchase, so it
// gets a fixed number. Failed reports do not count.
// TODO(founder): confirm the Starter number before the first sale; 3 is a placeholder.
export const FULL_REPORT_TOTAL: Readonly<Record<Plan, number | null>> = { free: 0, starter: 3, growth: null, pro: null, max: null };

// Days a lapsed monthly or annual plan keeps working while ops chases the renewal invoice.
export const PLAN_GRACE_DAYS = 7;

/** When a paid term stops counting: one month or one year after payment, plus grace. Starter (one-time) has no end date. */
export function planTermEnd(cycle: BillingCycle, paidAt: Date): Date | null {
  if (cycle === "one_time") return null;
  const end = new Date(paidAt);
  if (cycle === "monthly") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCFullYear(end.getUTCFullYear() + 1);
  return new Date(end.getTime() + PLAN_GRACE_DAYS * 86_400_000);
}

export function planRank(plan: Plan): number { return PLANS.indexOf(plan); }

export function hasFeature(rawPlan: string | null | undefined, feature: Feature): boolean {
  return planRank(normalizePlan(rawPlan)) >= planRank(FEATURES[feature].minPlan);
}

/** Plain-language refusal naming the plan that is needed. */
export function planRequiredMessage(feature: Feature): string {
  const { label, minPlan } = FEATURES[feature];
  const next = minPlan === "starter" || minPlan === "growth" ? "Contact SEctOr to request an invoice." : "Pro and Max are a founding-member waitlist: contact SEctOr to join.";
  return `${label} is part of the ${PLAN_NAMES[minPlan]} plan. ${next}`;
}

/** Start of the current calendar month in Asia/Kolkata (fixed UTC+5:30, no daylight saving), as a UTC instant. */
export function monthStartIst(now: Date = new Date()): Date {
  const offset = 330 * 60_000;
  const ist = new Date(now.getTime() + offset);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - offset);
}

/** Start of the next calendar month in Asia/Kolkata, as a UTC instant (when monthly allowances reset). */
export function nextMonthStartIst(now: Date = new Date()): Date {
  const offset = 330 * 60_000;
  const ist = new Date(now.getTime() + offset);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - offset);
}

/** What ops may pass to `set-plan`: the current plans plus the legacy names. */
export const SETTABLE_PLANS: readonly string[] = [...PLANS, ...Object.keys(LEGACY_PLAN_ALIASES)];
