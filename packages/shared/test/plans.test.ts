import { describe, it, expect } from "vitest";
import {
  DEFAULT_PLAN_CONFIGS, PLANS, plansFromResponse, SETTABLE_PLANS, billingPeriodEnd, billingPeriodStart, hasFeature, isPlanBillingCycle,
  limitReachedMessage, lowestPlanWith, normalizePlan, parsePlanLimits, planPrice, planRequiredMessage, type Feature,
} from "../src/plans.js";

// The plan table from the SEctOr Pricing Handoff (20 Dec 2026), sections 2 and 3.
describe("plans", () => {
  it("keeps legacy names working: pilot and paid as Growth, the retired Max as Pro", () => {
    expect(normalizePlan("pilot")).toBe("growth");
    expect(normalizePlan("paid")).toBe("growth");
    expect(normalizePlan("max")).toBe("pro");
    for (const p of PLANS) expect(normalizePlan(p)).toBe(p);
    expect(normalizePlan("enterprise")).toBe("free");
    expect(normalizePlan(null)).toBe("free");
    expect(PLANS).toEqual(["free", "starter", "growth", "pro"]);
  });

  it("matches the handoff's prices and badge", () => {
    const prices = Object.fromEntries(PLANS.map((p) => [p, [DEFAULT_PLAN_CONFIGS[p].monthlyPrice, DEFAULT_PLAN_CONFIGS[p].annualPrice, DEFAULT_PLAN_CONFIGS[p].badge]]));
    expect(prices).toEqual({ free: [0, 0, null], starter: [1_499, 14_999, null], growth: [3_999, 39_999, "Recommended"], pro: [7_999, 79_999, null] });
    // About 10 months: two months free. The handoff's annual figures are ₹9 above exactly 10 months.
    for (const p of ["starter", "growth", "pro"] as const) expect(planPrice(p, "annual") - planPrice(p, "monthly") * 10).toBe(9);
  });

  it("matches the handoff's limits table", () => {
    const pick = (p: (typeof PLANS)[number]) => { const l = DEFAULT_PLAN_CONFIGS[p].limits; return [l.websites, l.teamMembers, l.scoreRefresh, l.socialPosts, l.emailCampaigns, l.socialCalendar, l.emailToolConnection, l.monthlyReport, l.peerComparison, l.quarterlyFunderReport, l.quarterlyReviewCall]; };
    expect(pick("free")).toEqual([1, 0, "on_request", 0, 0, false, false, false, false, false, false]);
    expect(pick("starter")).toEqual([1, 1, "monthly", 0, 0, false, false, false, false, false, false]);
    expect(pick("growth")).toEqual([1, 3, "monthly", 15, 2, true, true, true, false, false, false]);
    expect(pick("pro")).toEqual([1, 10, "monthly", 40, 6, true, true, true, true, true, true]);
  });

  it("derives every gate from the limits", () => {
    const table: Record<Feature, string> = {
      full_report: "starter", wordpress_fix: "starter", social_posts: "growth", social_calendar: "growth", email_campaigns: "growth",
      email_tool: "growth", monthly_report: "growth", team_invite: "growth", peer_comparison: "pro", funder_report: "pro", design_video: "pro",
    };
    for (const [feature, lowest] of Object.entries(table) as [Feature, string][]) {
      expect(lowestPlanWith(feature), feature).toBe(lowest);
      for (const plan of PLANS) expect(hasFeature(plan, feature), `${plan} ${feature}`).toBe(PLANS.indexOf(plan) >= PLANS.indexOf(lowest as (typeof PLANS)[number]));
    }
    expect(hasFeature("max", "funder_report")).toBe(true);
    expect(hasFeature("paid", "peer_comparison")).toBe(false);
  });

  it("names the plan that is needed and the reset date when drafts run out", () => {
    expect(planRequiredMessage("full_report")).toContain("Starter");
    expect(planRequiredMessage("peer_comparison")).toContain("Pro");
    expect(limitReachedMessage(new Date("2027-01-14T18:30:00Z"))).toBe("You've used this month's drafts. They reset on 15 January 2027, or move up a plan.");
  });

  it("set-plan accepts current and legacy names only", () => {
    expect([...SETTABLE_PLANS].sort()).toEqual(["free", "growth", "max", "paid", "pilot", "pro", "starter"]);
  });

  it("invoices paid plans monthly or annually only", () => {
    for (const plan of PLANS) for (const cadence of ["one_time", "monthly", "annual"]) expect(isPlanBillingCycle(plan, cadence), `${plan}:${cadence}`).toBe(plan !== "free" && cadence !== "one_time");
  });

  it("resets counters on the billing date, in Asia/Kolkata", () => {
    const anchor = new Date("2026-10-15T06:00:00Z"); // activated on 15 October
    expect(billingPeriodStart(anchor, new Date("2026-12-20T00:00:00Z")).toISOString()).toBe("2026-12-14T18:30:00.000Z");
    expect(billingPeriodStart(anchor, new Date("2026-12-10T00:00:00Z")).toISOString()).toBe("2026-11-14T18:30:00.000Z");
    expect(billingPeriodEnd(anchor, new Date("2026-12-20T00:00:00Z")).toISOString()).toBe("2027-01-14T18:30:00.000Z");
    // Activated on the 31st: a 30-day month resets on its last day.
    const late = new Date("2026-08-31T06:00:00Z");
    expect(billingPeriodStart(late, new Date("2026-11-30T12:00:00Z")).toISOString()).toBe("2026-11-29T18:30:00.000Z");
    // No billing date recorded: the 1st, as before.
    expect(billingPeriodStart(null, new Date("2026-10-15T10:00:00Z")).toISOString()).toBe("2026-09-30T18:30:00.000Z");
    expect(billingPeriodStart(null, new Date("2026-09-30T20:00:00Z")).toISOString()).toBe("2026-09-30T18:30:00.000Z");
  });

  it("reads live prices, and never fills a gap with a default price", () => {
    const plans = PLANS.map((p) => ({ ...DEFAULT_PLAN_CONFIGS[p], monthlyPrice: 4_321 }));
    expect(plansFromResponse({ plans })?.growth.monthlyPrice).toBe(4_321);
    expect(plansFromResponse({ plans: plans.slice(1) })).toBeNull();
    for (const bad of [{ monthlyPrice: "4321" }, { annualPrice: -1 }, { monthlyPrice: Number.NaN }, { name: "" }, { limits: {} }]) {
      expect(plansFromResponse({ plans: plans.map((p) => (p.plan === "growth" ? { ...p, ...bad } : p)) })).toBeNull();
    }
    for (const body of [null, {}, { plans: "x" }, { plans: [null] }, { error: "server_error" }]) expect(plansFromResponse(body)).toBeNull();
  });

  it("refuses a stored limits row that is incomplete or wrongly typed", () => {
    expect(parsePlanLimits(DEFAULT_PLAN_CONFIGS.growth.limits)).toEqual(DEFAULT_PLAN_CONFIGS.growth.limits);
    expect(parsePlanLimits({ ...DEFAULT_PLAN_CONFIGS.growth.limits, socialPosts: "15" })).toBeNull();
    expect(parsePlanLimits({ ...DEFAULT_PLAN_CONFIGS.growth.limits, socialPosts: -1 })).toBeNull();
    expect(parsePlanLimits({ ...DEFAULT_PLAN_CONFIGS.growth.limits, scoreRefresh: "daily" })).toBeNull();
    expect(parsePlanLimits(null)).toBeNull();
  });
});
