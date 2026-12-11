import { describe, it, expect } from "vitest";
import * as cheerio from "cheerio";
import { MockAgent } from "undici";
import { findImpactStat, visibleText, meaningfulLastModified, runAudit } from "../src/audit.js";

// Cases taken from real NGO homepages tested on 2026-12-11, where the old checks passed for the wrong reason.
describe("front-loaded impact figure", () => {
  it("ignores code, styles, icons, menus, years and phone numbers", () => {
    const $ = cheerio.load(`<html><body>
      <style>.header_mid option{color:#000}</style>
      <script>w[u]=w[u]||[];o={ti:"343035041"}</script>
      <nav><a>Daan Utsav 2025</a><a>CAMaL Ki Taiyyari 2026</a></nav>
      <span aria-hidden="true">Huge-mail-at-sign-01</span>
      <p>Contact +91 80 4960 7200 / 080-23474351</p>
      <h1>Welcome</h1><p>We work with rural communities.</p></body></html>`);
    const text = visibleText($);
    expect(text).not.toContain("color");
    expect(text).not.toContain("2026");
    expect(findImpactStat(text)).toBeNull();
  });
  it.each([
    ["have impacted over 10 million rural poor", "10 million"],
    ["Transform lives of over 20 lakh people", "20 lakh"],
    ["87% of girls stayed in school", "87%"],
    ["Serving 2,00,000 meals a day", "2,00,000"],
    ["500+ volunteers", "500+"],
    ["working in 300 villages", "300 villages"],
    ["for 25 years", "25 years"],
  ])("finds the figure in %j", (text, figure) => {
    expect(findImpactStat(text)).toBe(figure);
  });
  it("does not count a bare year or a phone number", () => {
    expect(findImpactStat("Annual Report 2024-25")).toBeNull();
    expect(findImpactStat("Call +91 9115 9115 00")).toBeNull();
  });
});

describe("Last-Modified as a freshness signal", () => {
  const served = "Fri, 11 Dec 2026 14:20:40 GMT";
  it("ignores a date the server generated for this response", () => {
    expect(meaningfulLastModified("Fri, 11 Dec 2026 14:20:35 GMT", served)).toBe(false);
  });
  it("accepts a real, older modification date", () => {
    expect(meaningfulLastModified("Thu, 10 Dec 2026 00:42:22 GMT", served)).toBe(true);
  });
  it("ignores missing, malformed and future dates", () => {
    expect(meaningfulLastModified(undefined, served)).toBe(false);
    expect(meaningfulLastModified("yesterday", served)).toBe(false);
    expect(meaningfulLastModified("Sat, 12 Dec 2026 00:00:00 GMT", served)).toBe(false);
  });
});

async function audit(html: string, headers: Record<string, string> = {}) {
  const agent = new MockAgent(); agent.disableNetConnect(); const site = agent.get("https://ngo.example");
  site.intercept({ path: "/" }).reply(200, html, { headers: { "content-type": "text/html", ...headers } });
  site.intercept({ path: "/robots.txt" }).reply(404, "");
  site.intercept({ path: "/llms.txt" }).reply(404, "");
  try { return await runAudit("https://ngo.example/", { dispatcher: agent, allowUrl: async () => true }); } finally { await agent.close(); }
}
const check = (r: Awaited<ReturnType<typeof audit>>, id: string) => r.checks.find((c) => c.checkId === id)!;

describe("runAudit signals end to end", () => {
  it("fails both checks on a page whose only numbers are in CSS and whose date is generated", async () => {
    const now = new Date().toUTCString();
    const r = await audit("<html><head><style>a{color:#000}</style></head><body><h1>Hope</h1><p>About us</p></body></html>", { "last-modified": now, date: now });
    expect(check(r, "front_loaded_stat").passed).toBe(false);
    expect(check(r, "freshness")).toMatchObject({ passed: false, detail: expect.stringContaining("time of the request") });
  });
  it("passes both checks on a real figure and a structured-data date", async () => {
    const r = await audit('<html><head><script type="application/ld+json">{"@graph":[{"@type":"WebPage","dateModified":"2026-11-02T10:00:00+05:30"}]}</script></head><body><h1>Hope</h1><p>12,500 children reached last year.</p><p>More text about our work.</p></body></html>');
    expect(check(r, "front_loaded_stat")).toMatchObject({ passed: true, detail: expect.stringContaining("12,500") });
    expect(check(r, "freshness")).toMatchObject({ passed: true, detail: expect.stringContaining("2026-11-02") });
  });
});

describe("homepage response time", () => {
  it("is reported but never changes the score", async () => {
    const r = await audit("<html><body><h1>Hope</h1></body></html>");
    expect(r.speed.responseMs).toBeGreaterThanOrEqual(0);
    expect(r.speed.slow).toBe(false);
    expect(r.checks.reduce((n, c) => n + c.weight, 0)).toBe(100);
  });
  it("warns above 3 seconds in plain words", async () => {
    const { describeSpeed } = await import("../src/audit.js");
    expect(describeSpeed(3_000).slow).toBe(false);
    expect(describeSpeed(4_200)).toMatchObject({ slow: true, detail: expect.stringContaining("4.2 seconds") });
  });
});
