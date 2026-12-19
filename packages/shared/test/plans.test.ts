import { describe, it, expect } from "vitest";
import { PLANS, CONTENT_ALLOWANCE, INVITE_SEAT_LIMIT, PLAN_PRICES, SETTABLE_PLANS, hasFeature, isPlanBillingCycle, monthStartIst, normalizePlan, planRequiredMessage } from "../src/plans.js";

describe("plans", () => {
  it("treats legacy pilot and paid as starter; unknown values get no paid access", () => {
    expect(normalizePlan("pilot")).toBe("growth");
    expect(normalizePlan("paid")).toBe("growth");
    for (const p of PLANS) expect(normalizePlan(p)).toBe(p);
    expect(normalizePlan("enterprise")).toBe("free");
    expect(normalizePlan(null)).toBe("free");
  });

  it("matches the documented tier table", () => {
    const table = {
      full_report: ["free:no", "starter:yes", "growth:yes", "pro:yes", "max:yes"],
      wordpress_fix: ["free:no", "starter:yes", "growth:yes", "pro:yes", "max:yes"],
      content: ["free:no", "starter:no", "growth:yes", "pro:yes", "max:yes"],
      research_report: ["free:no", "starter:no", "growth:yes", "pro:yes", "max:yes"],
      team_invite: ["free:no", "starter:no", "growth:yes", "pro:yes", "max:yes"],
      distribution: ["free:no", "starter:no", "growth:no", "pro:yes", "max:yes"],
      ad_grants: ["free:no", "starter:no", "growth:no", "pro:no", "max:yes"],
      design_video: ["free:no", "starter:no", "growth:no", "pro:yes", "max:yes"],
    } as const;
    for (const [feature, cells] of Object.entries(table)) {
      for (const cell of cells) {
        const [plan, yes] = cell.split(":");
        expect(hasFeature(plan, feature as keyof typeof table), `${plan} ${feature}`).toBe(yes === "yes");
      }
    }
    expect(hasFeature("pilot", "full_report")).toBe(true);
    expect(hasFeature("paid", "ad_grants")).toBe(false);
  });

  it("content allowance: starter 15, growth and pro unset (no cap)", () => {
    expect(CONTENT_ALLOWANCE).toEqual({ free: 0, starter: 0, growth: 15, pro: null, max: null });
    expect(INVITE_SEAT_LIMIT).toEqual({ free: 0, starter: 0, growth: 3, pro: null, max: null });
  });

  it("names the plan that is needed", () => {
    expect(planRequiredMessage("full_report")).toContain("Starter");
    expect(planRequiredMessage("ad_grants")).toContain("Max");
  });

  it("set-plan accepts current and legacy names only", () => {
    expect([...SETTABLE_PLANS].sort()).toEqual(["free", "growth", "max", "paid", "pilot", "pro", "starter"]);
  });

  it("keeps the confirmed public prices in one shared table", () => {
    expect(PLAN_PRICES).toEqual({
      free: { one_time: 0, monthly: 0, annual: 0 },
      starter: { one_time: 1999, monthly: null, annual: null },
      growth: { one_time: null, monthly: 5_999, annual: 53_999 },
      pro: { one_time: null, monthly: 12_999, annual: 116_999 },
      max: { one_time: null, monthly: 21_999, annual: 197_999 },
    });
  });
  it("accepts only the one-time Starter cadence and recurring subscription cadences", () => {
    for (const plan of PLANS) for (const cadence of ["one_time", "monthly", "annual"] as const) expect(isPlanBillingCycle(plan, cadence), `${plan}:${cadence}`).toBe(plan === "starter" ? cadence === "one_time" : plan !== "free" && cadence !== "one_time");
  });

  it("month starts at midnight on the 1st in Asia/Kolkata", () => {
    expect(monthStartIst(new Date("2026-10-15T10:00:00Z")).toISOString()).toBe("2026-09-30T18:30:00.000Z");
    // 20:00 UTC on 30 Sep is already 1 Oct in India
    expect(monthStartIst(new Date("2026-09-30T20:00:00Z")).toISOString()).toBe("2026-09-30T18:30:00.000Z");
    expect(monthStartIst(new Date("2026-09-30T18:29:00Z")).toISOString()).toBe("2026-08-31T18:30:00.000Z");
  });
});
