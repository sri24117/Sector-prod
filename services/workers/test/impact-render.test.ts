import { describe, it, expect } from "vitest";
import { summarizeProgrammes, type ImpactSnapshot } from "@sector/shared/impact";
import { renderImpactHtml, barChart } from "../src/impact/render.js";

const months = ["2026-09", "2026-10", "2026-11"];
const programmes = summarizeProgrammes("Asha Foundation",
  [{ id: "p1", name: "Reading circles", description: "Weekly reading groups in 12 villages.", csrArea: "ii" }],
  [
    { id: "a", programId: "p1", name: "Sessions held", kind: "activity", unit: "count", target: 100, measurementMethod: null },
    { id: "b", programId: "p1", name: "Children reading at grade level", kind: "outcome", unit: "percent", target: null, measurementMethod: "the ASER reading test" },
    { id: "c", programId: "p1", name: "Books bought", kind: "output", unit: "count", target: null, measurementMethod: null },
  ],
  [
    { indicatorId: "a", month: "2026-09", value: 30, sourceLabel: "Attendance register", reviewed: true },
    { indicatorId: "a", month: "2026-11", value: 25, sourceLabel: "Attendance register", reviewed: true },
    { indicatorId: "b", month: "2026-11", value: 42, sourceLabel: "Term test sheet", reviewed: true },
  ], months);

const snapshot = (over: Partial<ImpactSnapshot> = {}): ImpactSnapshot => ({
  version: 1, kind: "impact", template: "general", organizationName: "Asha Foundation", csr1RegistrationNo: null,
  from: "2026-09", to: "2026-11", months, programmes, funder: null, generatedAt: "2026-12-19T10:00:00.000Z", ...over,
});

describe("impact report", () => {
  it("shows reviewed figures, sources and Not recorded, with no scripts", () => {
    const html = renderImpactHtml(snapshot());
    expect(html).toContain("SEctOr impact report");
    expect(html).toContain("Sessions held: 55 in total, 55% of the target of 100 (recorded for 2 of 3 months).");
    expect(html).toContain("Attendance register");
    expect(html).toContain("Books bought: not recorded for September 2026 to November 2026.");
    expect(html).toContain("not audited or verified by SEctOr");
    expect(html).not.toContain("CSR-1");
    expect(html).not.toMatch(/<script/i);
  });

  it("draws missing months as outlines, not as zero bars", () => {
    const svg = barChart(programmes[0]!.indicators[0]!);
    expect(svg.match(/class="bar"/g)).toHaveLength(2);
    expect(svg.match(/class="nr"/g)).toHaveLength(1);
    expect(svg).toContain("October 2026: Not recorded");
  });

  it("CSR template shows the funder, CSR-1 number, Schedule VII area and the filing note", () => {
    const html = renderImpactHtml(snapshot({ kind: "donor", template: "csr", csr1RegistrationNo: "CSR00012345", funder: { name: "Acme Ltd", amountSanctioned: 500000, amountUtilised: 125000.5 } }), { name: "Jyutrix", logoDataUri: null, contact: "jyutrix.io", doneForYou: null });
    expect(html).toContain("Jyutrix CSR report");
    expect(html).toContain("Prepared for Acme Ltd");
    expect(html).toContain("CSR00012345");
    expect(html).toContain("₹5,00,000");
    expect(html).toContain("₹1,25,000.50");
    expect(html).toContain("Schedule VII area (ii)");
    expect(html).toContain("Form CSR-2");
  });

  it("escapes everything the organisation typed", () => {
    const evil = `<img src=x onerror=alert(1)>`;
    const html = renderImpactHtml(snapshot({ organizationName: evil, funder: { name: evil, amountSanctioned: null, amountUtilised: null }, kind: "donor" }));
    expect(html).not.toContain(evil);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("Not provided");
  });
});
