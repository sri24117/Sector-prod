import { describe, it, expect } from "vitest";
import { activeAddons, addonRequiredMessage, ADDON_PRICES, ADDONS } from "../src/addons.js";
import { parseMonth, monthsBetween, parseValue, formatValue, groupIndian, summarizeIndicator, programmeStory, currentMonthIst, isScheduleViiCode, type IndicatorFacts, type ResultFacts } from "../src/impact.js";

const now = new Date("2026-12-19T12:00:00Z");
const day = 86_400_000;

describe("add-ons", () => {
  const grant = (addon: string, from = -10, until: number | null = null) => ({ addon, activeFrom: new Date(now.getTime() + from * day), expiresAt: until === null ? null : new Date(now.getTime() + until * day) });

  it("count only on a paid plan, inside their dates", () => {
    expect([...activeAddons([grant("impact_reporting")], "starter", now)]).toEqual(["impact_reporting"]);
    expect([...activeAddons([grant("impact_reporting")], "free", now)]).toEqual([]);
    expect([...activeAddons([grant("impact_reporting")], null, now)]).toEqual([]);
    expect([...activeAddons([grant("impact_reporting", 1)], "growth", now)]).toEqual([]);
    expect([...activeAddons([grant("impact_reporting", -40, -1)], "growth", now)]).toEqual([]);
    expect([...activeAddons([grant("impact_reporting", -40, 1)], "pro", now)]).toEqual(["impact_reporting"]);
  });

  it("donor reporting needs impact reporting, and unknown names are ignored", () => {
    expect([...activeAddons([grant("donor_reporting")], "pro", now)]).toEqual([]);
    expect([...activeAddons([grant("donor_reporting"), grant("impact_reporting")], "pro", now)].sort()).toEqual(["donor_reporting", "impact_reporting"]);
    expect([...activeAddons([grant("everything")], "max", now)]).toEqual([]);
  });

  it("explains what is missing in plain words", () => {
    expect(addonRequiredMessage("impact_reporting", "free")).toMatch(/paid plans \(Starter and above\)/);
    expect(addonRequiredMessage("donor_reporting", "growth")).toMatch(/needs Impact reporting/);
  });

  it("promises no price until the founder sets one", () => {
    for (const a of ADDONS) expect(ADDON_PRICES[a]).toEqual({ monthly: null, annual: null });
  });
});

describe("months", () => {
  it("accepts past and current months in India, and nothing in the future", () => {
    expect(currentMonthIst(new Date("2026-12-31T19:00:00Z"))).toBe("2027-01"); // already 1 January in India
    expect(parseMonth("2026-12", now)).toBe("2026-12");
    expect(parseMonth("2027-01", now)).toBeNull();
    expect(parseMonth("2026-13", now)).toBeNull();
    expect(parseMonth("2026-1", now)).toBeNull();
    expect(parseMonth(202611, now)).toBeNull();
  });

  it("lists a period's months and refuses backwards or overlong ranges", () => {
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsBetween("2026-05", "2026-05")).toEqual(["2026-05"]);
    expect(monthsBetween("2026-05", "2026-04")).toBeNull();
    expect(monthsBetween("2020-01", "2026-01")).toBeNull();
  });
});

describe("values", () => {
  it("validates per unit", () => {
    expect(parseValue("count", "1,250")).toEqual({ value: "1250" });
    expect(parseValue("count", "12.5")).toHaveProperty("error");
    expect(parseValue("count", "-3")).toHaveProperty("error");
    expect(parseValue("inr", "125000.5")).toEqual({ value: "125000.50" });
    expect(parseValue("inr", "1.234")).toHaveProperty("error");
    expect(parseValue("percent", 42)).toEqual({ value: "42.00" });
    expect(parseValue("percent", "101")).toHaveProperty("error");
    expect(parseValue("count", "1e5")).toHaveProperty("error");
    expect(parseValue("count", "")).toHaveProperty("error");
  });

  it("formats Indian style, and says Not recorded instead of zero", () => {
    expect(groupIndian(12345678)).toBe("1,23,45,678");
    expect(groupIndian(999)).toBe("999");
    expect(formatValue("inr", 125000.5)).toBe("₹1,25,000.50");
    expect(formatValue("inr", 2000)).toBe("₹2,000");
    expect(formatValue("percent", 42)).toBe("42%");
    expect(formatValue("count", 0)).toBe("0");
    expect(formatValue("count", null)).toBe("Not recorded");
  });
});

describe("summaries and story", () => {
  const sessions: IndicatorFacts = { id: "a", name: "Reading sessions held", kind: "activity", unit: "count", target: 100, measurementMethod: null };
  const level: IndicatorFacts = { id: "b", name: "Children reading at grade level", kind: "outcome", unit: "percent", target: null, measurementMethod: "the ASER reading test" };
  const funds: IndicatorFacts = { id: "c", name: "Funds used", kind: "output", unit: "inr", target: null, measurementMethod: null };
  const r = (indicatorId: string, month: string, value: number, reviewed = true): ResultFacts => ({ indicatorId, month, value, sourceLabel: "Centre register", reviewed });
  const months = ["2026-09", "2026-10", "2026-11"];

  it("adds up counts, keeps the latest percentage, and ignores unreviewed results", () => {
    const s = summarizeIndicator(sessions, [r("a", "2026-09", 30), r("a", "2026-11", 25), r("a", "2026-10", 99, false), r("b", "2026-09", 5)], months);
    expect(s.total).toBe(55);
    expect(s.series.map((x) => x.value)).toEqual([30, null, 25]);
    expect(s.monthsRecorded).toBe(2);
    expect(s.progressPercent).toBe(55);
    const p = summarizeIndicator(level, [r("b", "2026-09", 30), r("b", "2026-11", 42)], months);
    expect(p.total).toBe(42);
    expect(p.latestMonth).toBe("2026-11");
  });

  it("missing data is null, not zero", () => {
    const s = summarizeIndicator(funds, [], months);
    expect(s.total).toBeNull();
    expect(s.series.every((x) => x.value === null)).toBe(true);
  });

  it("tells the story from the numbers only, and names what is missing", () => {
    const sums = [summarizeIndicator(sessions, [r("a", "2026-09", 30), r("a", "2026-11", 25)], months), summarizeIndicator(level, [r("b", "2026-11", 42)], months), summarizeIndicator(funds, [], months)];
    const story = programmeStory("Asha Foundation", "Reading circles", sums, "2026-09", "2026-11");
    expect(story[0]).toBe("In September 2026 to November 2026, Asha Foundation reported these results for Reading circles.");
    expect(story).toContain("Reading sessions held: 55 in total, 55% of the target of 100 (recorded for 2 of 3 months).");
    expect(story).toContain("Children reading at grade level: 42% in November 2026, measured by the ASER reading test (recorded for 1 of 3 months).");
    expect(story).toContain("Funds used: not recorded for September 2026 to November 2026.");
    expect(programmeStory("Asha", "Empty", [summarizeIndicator(funds, [], months)], "2026-09", "2026-11")).toEqual(["No reviewed results were recorded for Empty in September 2026 to November 2026."]);
  });

  it("knows the Schedule VII clause codes", () => {
    expect(isScheduleViiCode("ii")).toBe(true);
    expect(isScheduleViiCode("xiii")).toBe(false);
  });
});
