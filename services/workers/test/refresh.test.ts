import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CONFIGS } from "@sector/shared/plans";
import { dueForRefresh } from "../src/refresh.js";

const now = new Date("2026-12-20T06:00:00Z"); // 20 Dec, 11:30 in Asia/Kolkata
const anchor = new Date("2026-11-15T05:00:00Z"); // billing date: the 15th

describe("monthly score refresh", () => {
  it("never refreshes the free check, which runs on request", () => {
    expect(dueForRefresh(DEFAULT_PLAN_CONFIGS.free.limits, null, anchor, now)).toBe(false);
  });
  it("refreshes a paid plan once per billing month", () => {
    const starter = DEFAULT_PLAN_CONFIGS.starter.limits;
    expect(dueForRefresh(starter, null, anchor, now)).toBe(true);
    expect(dueForRefresh(starter, new Date("2026-12-10T00:00:00Z"), anchor, now)).toBe(true);
    expect(dueForRefresh(starter, new Date("2026-12-16T00:00:00Z"), anchor, now)).toBe(false);
  });
  it("uses the 1st when no billing date is recorded", () => {
    expect(dueForRefresh(DEFAULT_PLAN_CONFIGS.growth.limits, new Date("2026-12-02T00:00:00Z"), null, now)).toBe(false);
    expect(dueForRefresh(DEFAULT_PLAN_CONFIGS.growth.limits, new Date("2026-11-30T00:00:00Z"), null, now)).toBe(true);
  });
});
