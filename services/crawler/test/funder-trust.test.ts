import { describe, expect, it } from "vitest";
import * as cheerio from "cheerio";
import { funderTrustSignals } from "../src/audit.js";

const passed = (html: string) => Object.fromEntries(funderTrustSignals(cheerio.load(html)).map((s) => [s.id, s.passed]));

describe("funder trust check", () => {
  it("finds registration, financials, contact and people signals on the homepage", () => {
    const html = `<body><p>Registered under Section 12A and 80G of the Income Tax Act.</p>
      <a href="/reports/annual-report-2025.pdf">Annual Report 2025</a><a href="mailto:hello@example.org">Email us</a><a href="/our-team">Our team</a></body>`;
    expect(passed(html)).toEqual({ registration: true, financials: true, contact: true, people: true });
  });
  it("reports each missing signal plainly, without guessing", () => {
    const signals = funderTrustSignals(cheerio.load("<body><h1>Welcome</h1><a href='/donate'>Donate</a></body>"));
    expect(signals.every((s) => !s.passed)).toBe(true);
    expect(signals.find((s) => s.id === "registration")!.detail).toContain("12A");
  });
  it("does not count a year or a phone-free contact word as registration", () => {
    const result = passed("<body><p>Since 2012, 80 girls a year.</p><a href='/contact-us'>Reach us</a></body>");
    expect(result.registration).toBe(false);
    expect(result.contact).toBe(true);
  });
});
