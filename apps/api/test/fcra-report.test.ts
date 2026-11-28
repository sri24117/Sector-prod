import { describe, expect, it } from "vitest";
import {
  ELIGIBILITY_CHECKS,
  FCRA_DISCLAIMER,
  buildFcraEligibilityData,
  renderFcraEligibilityPdf,
} from "../src/routes/fcra-report.js";

describe("FCRA eligibility report", () => {
  it("maps all 7 checks to unknown when no audit exists", () => {
    const data = buildFcraEligibilityData(
      { name: "Hope Trust" },
      {
        orgType: "trust",
        websiteUrl: "https://hopetrust.org",
        panNumber: "AAATH1234A",
        section12ANumber: "12A-001",
        section80GNumber: "80G-001",
        fcraSelfDeclared: true,
        fcraRegistrationNo: "010230456",
        fcraConfirmedAt: null,
      },
      null,
      [],
      new Date("2026-11-28T00:00:00Z"),
    );

    expect(data.checks).toHaveLength(7);
    expect(data.checks.map((c) => c.checkId)).toEqual(ELIGIBILITY_CHECKS.map((c) => c.checkId));
    expect(data.checks.every((c) => c.status === "unknown")).toBe(true);
    expect(data.fcraBadge).toBe("Self-Declared");
    expect(data.httpsEnabled).toBe(true);
  });

  it("shows Ops-Verified badge only when fcraConfirmedAt is set", () => {
    const data = buildFcraEligibilityData(
      { name: "Hope Trust" },
      {
        orgType: "ngo",
        websiteUrl: null,
        panNumber: null,
        section12ANumber: null,
        section80GNumber: null,
        fcraSelfDeclared: true,
        fcraRegistrationNo: "010230456",
        fcraConfirmedAt: new Date("2026-11-01T10:00:00Z"),
      },
      { score: 85, runAt: new Date("2026-11-20T00:00:00Z") },
      [
        { checkId: "schema", passed: true, detail: "JSON-LD found" },
        { checkId: "llms_txt", passed: false, detail: "Missing" },
        { checkId: "unmapped_custom_check", passed: true, detail: "Should be ignored" },
      ],
    );

    expect(data.fcraBadge).toBe("Ops-Verified ✓");
    expect(data.fcraConfirmedAt).toBe("2026-11-01");
    expect(data.checks.find((c) => c.checkId === "schema")?.status).toBe("pass");
    expect(data.checks.find((c) => c.checkId === "llms_txt")?.status).toBe("fail");
    expect(data.checks).toHaveLength(7);
  });

  it("renders a valid PDF buffer and preserves the verbatim disclaimer", async () => {
    expect(FCRA_DISCLAIMER).toContain(
      "FCRA registration number, PAN, 12A and 80G values are entered by the organisation",
    );
    expect(FCRA_DISCLAIMER).toContain("does not constitute legal or regulatory advice.");

    const data = buildFcraEligibilityData(
      { name: "Prakash Learning Trust" },
      {
        orgType: "trust",
        websiteUrl: "https://prakashtrust.org",
        panNumber: "AAATP1234A",
        section12ANumber: null,
        section80GNumber: null,
        fcraSelfDeclared: false,
        fcraRegistrationNo: null,
        fcraConfirmedAt: null,
      },
      null,
      [],
      new Date("2026-11-28T00:00:00Z"),
    );

    const pdf = await renderFcraEligibilityPdf(data);
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1000);
  });
});
