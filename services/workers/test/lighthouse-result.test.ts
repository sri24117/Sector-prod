import { describe, it, expect, vi } from "vitest";
import { measureWithRetry, toLighthouseResult } from "../src/report/collect.js";

const lhr = (over: Record<string, unknown> = {}, performance: number | null = 0.42) => ({
  categories: {
    performance: { score: performance, auditRefs: [{ id: "largest-contentful-paint" }] },
    seo: { score: 1, auditRefs: [] }, accessibility: { score: 0.98, auditRefs: [] }, "best-practices": { score: 0.96, auditRefs: [] },
  },
  audits: { "largest-contentful-paint": { id: "largest-contentful-paint", title: "LCP", score: 0.3, scoreDisplayMode: "numeric", numericValue: 5200 } },
  ...over,
}) as never;

describe("a Lighthouse run becomes scores only when it measured the page", () => {
  it("keeps real scores and metrics", () => {
    const r = toLighthouseResult("https://ngo.example.org/", lhr());
    expect(r.scores).toEqual({ performance: 42, seo: 100, accessibility: 98, bestPractices: 96 });
    expect(r.metrics.lcpMs).toBe(5200);
  });
  it("keeps a genuine zero", () => {
    expect(toLighthouseResult("https://ngo.example.org/", lhr({}, 0)).scores.performance).toBe(0);
  });
  it("refuses a run that saw a blank page instead of scoring it 0", () => {
    expect(() => toLighthouseResult("https://ngo.example.org/", lhr({ runtimeError: { code: "NO_FCP", message: "The page did not paint any content." } }, null))).toThrow(/NO_FCP/);
  });
  it("refuses a run with an unmeasured area instead of scoring it 0", () => {
    expect(() => toLighthouseResult("https://ngo.example.org/", lhr({}, null))).toThrow(/performance/);
  });
});

describe("a homepage the first run cannot see is measured again with animations off", () => {
  const good = toLighthouseResult("https://ngo.example.org/", lhr());

  it("runs once when the first run works, and does not mark the result", async () => {
    const run = vi.fn(async () => good);
    expect(await measureWithRetry(run)).toEqual(good);
    expect(run.mock.calls).toEqual([[false]]);
  });
  it("retries once with animations off and says so on the result", async () => {
    const run = vi.fn(async (animationsOff: boolean) => { if (!animationsOff) throw new Error("NO_FCP"); return good; });
    expect(await measureWithRetry(run)).toEqual({ ...good, animationsOff: true });
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("gives up after the second failure", async () => {
    const run = vi.fn(async () => { throw new Error("NO_FCP"); });
    await expect(measureWithRetry(run)).rejects.toThrow("NO_FCP");
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("does not start again once the report has run out of time", async () => {
    const c = new AbortController(); c.abort();
    const run = vi.fn(async () => { throw new Error("killed"); });
    await expect(measureWithRetry(run, c.signal)).rejects.toThrow("killed");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
