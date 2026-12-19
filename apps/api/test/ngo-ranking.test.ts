import { describe, it, expect } from "vitest";
import { DEFAULT_RANKING_CONFIG, rankNgos, scoreNgo, type NgoSignals } from "../src/lib/ngo-ranking.js";

const now = new Date("2026-12-19T00:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const day = (n: number) => daysAgo(n).toISOString().slice(0, 10);
const ngo = (id: string, over: Partial<NgoSignals> = {}): NgoSignals =>
  ({ organizationId: id, name: id, scores: [], latestScore: null, postingDays: [], impact: [], ...over });
const posts = (count: number, fromDaysAgo: number, toDaysAgo: number) =>
  Array.from({ length: count }, (_, i) => day(fromDaysAgo - Math.floor((i * (fromDaysAgo - toDaysAgo)) / Math.max(count, 1))));

describe("NGO ranking", () => {
  it("puts the fastest-improving NGO above a flat one with the same current score", () => {
    const rising = ngo("rising", { scores: [{ at: daysAgo(80), score: 50 }, { at: daysAgo(5), score: 70 }], postingDays: posts(8, 80, 5) });
    const flat = ngo("flat", { scores: [{ at: daysAgo(80), score: 70 }, { at: daysAgo(5), score: 70 }], postingDays: posts(8, 80, 5) });
    const [first, second] = rankNgos([flat, rising], now);
    expect(first!.organizationId).toBe("rising");
    expect(first!.facts.websiteChange).toBe(20);
    expect(second!.facts.websiteChange).toBe(0);
    expect(first!.rank).toBe(1);
  });

  it("treats a single audit as level only, with no trend", () => {
    const r = scoreNgo(ngo("one", { scores: [{ at: daysAgo(10), score: 60 }] }), now);
    expect(r.components.website).toEqual({ score: 60, level: 0.6, trend: null });
    expect(r.facts.websiteChange).toBeNull();
  });

  it("uses the latest audit outside the window as a level when nothing is recent", () => {
    const r = scoreNgo(ngo("old", { latestScore: { at: daysAgo(400), score: 80 } }), now);
    expect(r.components.website?.score).toBe(80);
  });

  it("re-weights over the signals that exist and reports what is missing", () => {
    const r = scoreNgo(ngo("no-impact", { scores: [{ at: daysAgo(5), score: 100 }], postingDays: posts(24, 89, 1) }), now);
    expect(r.missing).toEqual(["impact"]);
    expect(r.coverage).toBe(0.65);
    // Weighted over website (0.4) and posting (0.25) only. Steady posting at target is a full
    // level with a flat trend, so it scores below 100: movers are meant to outrank steady sites.
    expect(r.score).toBe(Math.round((0.4 * 100 + 0.25 * r.components.posting!.score) / 0.65));
    expect(r.thinData).toBe(false);
  });

  it("rewards more recent posting over the same total spread earlier", () => {
    const speedingUp = scoreNgo(ngo("up", { scores: [{ at: daysAgo(5), score: 60 }], postingDays: [...posts(2, 85, 50), ...posts(10, 40, 1)] }), now);
    const slowingDown = scoreNgo(ngo("down", { scores: [{ at: daysAgo(5), score: 60 }], postingDays: [...posts(10, 85, 50), ...posts(2, 40, 1)] }), now);
    expect(speedingUp.components.posting!.trend!).toBeGreaterThan(0.5);
    expect(slowingDown.components.posting!.trend!).toBeLessThan(0.5);
    expect(speedingUp.score!).toBeGreaterThan(slowingDown.score!);
  });

  it("ignores posting days outside the window", () => {
    const r = scoreNgo(ngo("p", { scores: [{ at: daysAgo(5), score: 50 }], postingDays: [day(200), day(-3)] }), now);
    expect(r.facts.postsPerMonth).toBe(0);
  });

  it("compares impact growth, never raw impact numbers", () => {
    const small = scoreNgo(ngo("small", { impact: [{ month: "2026-10", value: 10 }, { month: "2026-11", value: 12 }, { month: "2026-12", value: 20 }] }), now);
    const big = scoreNgo(ngo("big", { impact: [{ month: "2026-10", value: 10_000 }, { month: "2026-11", value: 10_000 }, { month: "2026-12", value: 10_000 }] }), now);
    expect(small.facts.impactGrowth).toBe(0.82);
    expect(big.facts.impactGrowth).toBe(0);
    expect(small.components.impact!.score).toBeGreaterThan(big.components.impact!.score);
  });

  it("ranks thin-data NGOs after NGOs with enough data, whatever their score", () => {
    const impactOnly = ngo("impact-only", { impact: [{ month: "2026-11", value: 5 }, { month: "2026-12", value: 50 }] });
    const solid = ngo("solid", { scores: [{ at: daysAgo(5), score: 40 }], postingDays: posts(3, 60, 5) });
    const ranked = rankNgos([impactOnly, solid], now);
    expect(ranked.map((r) => r.organizationId)).toEqual(["solid", "impact-only"]);
    expect(ranked[1]!.thinData).toBe(true);
    expect(ranked[1]!.score!).toBeGreaterThan(ranked[0]!.score!);
  });

  it("counts zero posts against the score but not as data, so one audit alone is thin", () => {
    const r = scoreNgo(ngo("audit-only", { scores: [{ at: daysAgo(5), score: 90 }] }), now);
    expect(r.components.posting?.score).toBe(0);
    expect(r.coverage).toBe(0.4);
    expect(r.thinData).toBe(true);
  });

  it("gives no score to an NGO with no signal at all and lists it last", () => {
    const ranked = rankNgos([ngo("empty"), ngo("some", { scores: [{ at: daysAgo(5), score: 10 }] })], now);
    expect(ranked.at(-1)).toMatchObject({ organizationId: "empty", score: null, missing: ["website", "impact", "posting"] });
  });

  it("is deterministic: the same input gives the same ranking", () => {
    const input = [ngo("b", { scores: [{ at: daysAgo(5), score: 50 }] }), ngo("a", { scores: [{ at: daysAgo(5), score: 50 }] })];
    expect(rankNgos(input, now)).toEqual(rankNgos([...input].reverse(), now));
    expect(rankNgos(input, now).map((r) => r.name)).toEqual(["a", "b"]);
  });

  it("keeps the documented defaults (change them deliberately)", () => {
    expect(DEFAULT_RANKING_CONFIG.weights).toEqual({ website: 0.4, impact: 0.35, posting: 0.25 });
    expect(DEFAULT_RANKING_CONFIG.windowDays).toBe(90);
  });
});
