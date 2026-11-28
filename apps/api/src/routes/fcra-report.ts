import type { FastifyInstance } from "fastify";
import PDFDocument from "pdfkit";
import { scopedDb } from "@sector/db";
import { authenticate } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";

// Legal/trust requirement: self-declared statutory numbers must never be
// presented as SEctOr-verified unless ops has confirmed FCRA separately.
export const FCRA_DISCLAIMER =
  "FCRA registration number, PAN, 12A and 80G values are entered by the organisation and " +
  "have not been independently verified by SEctOr unless a verification badge is shown. " +
  "This document is for internal reference only and does not constitute legal or regulatory advice.";

export const ELIGIBILITY_CHECKS = [
  { checkId: "schema", label: "Structured organisation data (Schema.org)" },
  { checkId: "robots_txt_ai_block", label: "Search & AI crawler access (robots.txt)" },
  { checkId: "llms_txt", label: "AI summary file (llms.txt)" },
  { checkId: "heading_hierarchy", label: "Page heading structure (H1/H2)" },
  { checkId: "faq_pairs", label: "Structured Q&A / FAQ pairs" },
  { checkId: "front_loaded_stat", label: "Front-loaded impact evidence" },
  { checkId: "freshness", label: "Content freshness signal" },
] as const;

export type EligibilityCheckStatus = "pass" | "fail" | "unknown";

export interface FcraEligibilityCheckItem {
  checkId: string;
  label: string;
  status: EligibilityCheckStatus;
  detail: string | null;
}

export interface FcraEligibilityReportData {
  organizationName: string;
  orgType: string;
  websiteUrl: string;
  httpsEnabled: boolean | null;
  panNumber: string;
  section12ANumber: string;
  section80GNumber: string;
  fcraRegistrationNo: string;
  fcraBadge: "Ops-Verified ✓" | "Self-Declared" | "Not Declared";
  fcraConfirmedAt: string | null;
  generatedDate: string;
  auditDate: string | null;
  auditScore: number | null;
  checks: FcraEligibilityCheckItem[];
}

const ORG_TYPE_LABELS: Record<string, string> = {
  ngo: "Non-Governmental Organization / Charity",
  trust: "Public Charitable Trust",
  society: "Registered Society",
  section_8: "Section 8 Non-Profit Company",
  csr: "Corporate Social Responsibility (CSR) Foundation",
  foundation: "Private / Family Foundation",
  social_enterprise: "Social Enterprise",
};

export interface OrgRecordInput {
  name: string;
}

export interface ProfileRecordInput {
  orgType: string | null;
  websiteUrl: string | null;
  panNumber: string | null;
  section12ANumber: string | null;
  section80GNumber: string | null;
  fcraSelfDeclared: boolean;
  fcraRegistrationNo: string | null;
  fcraConfirmedAt: Date | string | null;
}

export interface AuditRecordInput {
  score: number;
  runAt: Date | string;
}

export interface FindingRecordInput {
  checkId: string;
  passed: boolean;
  detail: string | null;
}

export function buildFcraEligibilityData(
  org: OrgRecordInput,
  profile: ProfileRecordInput,
  latestAudit: AuditRecordInput | null,
  findings: FindingRecordInput[],
  now: Date = new Date(),
): FcraEligibilityReportData {
  const byCheckId = new Map<string, FindingRecordInput>();
  for (const f of findings) {
    byCheckId.set(f.checkId, f);
  }

  const fcraBadge: FcraEligibilityReportData["fcraBadge"] = profile.fcraConfirmedAt
    ? "Ops-Verified ✓"
    : profile.fcraSelfDeclared
      ? "Self-Declared"
      : "Not Declared";

  const confirmedIso = profile.fcraConfirmedAt
    ? new Date(profile.fcraConfirmedAt).toISOString().slice(0, 10)
    : null;

  const auditIso = latestAudit
    ? new Date(latestAudit.runAt).toISOString().slice(0, 10)
    : null;

  const websiteUrl = profile.websiteUrl?.trim() || "Not provided";
  const httpsEnabled = profile.websiteUrl
    ? profile.websiteUrl.trim().toLowerCase().startsWith("https://")
    : null;

  const checks: FcraEligibilityCheckItem[] = ELIGIBILITY_CHECKS.map((item) => {
    const found = latestAudit ? byCheckId.get(item.checkId) : undefined;
    if (!found) {
      return {
        checkId: item.checkId,
        label: item.label,
        status: "unknown",
        detail: latestAudit ? "Not checked in latest audit" : "No audit completed yet",
      };
    }
    return {
      checkId: item.checkId,
      label: item.label,
      status: found.passed ? "pass" : "fail",
      detail: found.detail ?? null,
    };
  });

  return {
    organizationName: org.name,
    orgType: (profile.orgType && ORG_TYPE_LABELS[profile.orgType]) || profile.orgType || "Not provided",
    websiteUrl,
    httpsEnabled,
    panNumber: profile.panNumber?.trim() || "Not provided",
    section12ANumber: profile.section12ANumber?.trim() || "Not provided",
    section80GNumber: profile.section80GNumber?.trim() || "Not provided",
    fcraRegistrationNo: profile.fcraRegistrationNo?.trim() || "Not provided",
    fcraBadge,
    fcraConfirmedAt: confirmedIso,
    generatedDate: now.toISOString().slice(0, 10),
    auditDate: auditIso,
    auditScore: latestAudit ? latestAudit.score : null,
    checks,
  };
}

export async function renderFcraEligibilityPdf(data: FcraEligibilityReportData): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 48, bottom: 48, left: 50, right: 50 },
      info: {
        Title: `Website & FCRA Eligibility Summary — ${data.organizationName}`,
        Author: "SEctOr",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", (err: Error) => reject(err));

    const emerald = "#087A50";
    const forest = "#064E3B";
    const ink = "#171A19";
    const muted = "#737D77";
    const border = "#DCE4DF";
    const surface = "#F8FAF9";
    const passGreen = "#168653";
    const failGrey = "#9AA39E";
    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Header band
    doc.fontSize(18).fillColor(emerald).font("Helvetica-Bold").text("SEctOr", { continued: true });
    doc.fontSize(10).fillColor(muted).font("Helvetica").text(`   |   WEBSITE ELIGIBILITY SUMMARY`, { align: "left" });
    doc.moveDown(0.3);
    doc.fontSize(9).fillColor(muted).text(`Generated: ${data.generatedDate}`);
    doc.moveDown(0.6);
    doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.margins.left + pageWidth, doc.y).strokeColor(emerald).lineWidth(1.5).stroke();
    doc.moveDown(1);

    // Section A: Organisation Identity
    doc.fontSize(12).fillColor(forest).font("Helvetica-Bold").text("A. Organisation Identity & Statutory Records");
    doc.moveDown(0.5);

    const badgeColor =
      data.fcraBadge === "Ops-Verified ✓"
        ? passGreen
        : data.fcraBadge === "Self-Declared"
          ? "#D99A32"
          : muted;

    doc.fontSize(10).fillColor(ink).font("Helvetica-Bold").text("FCRA Status: ", { continued: true });
    doc.fillColor(badgeColor).font("Helvetica-Bold").text(data.fcraBadge, { continued: !!data.fcraConfirmedAt });
    if (data.fcraConfirmedAt) {
      doc.fillColor(muted).font("Helvetica").text(` (Confirmed ${data.fcraConfirmedAt})`);
    }
    doc.moveDown(0.5);

    const identityRows: [string, string][] = [
      ["Organisation Name", data.organizationName],
      ["Organisation Type", data.orgType],
      ["Primary Website", data.websiteUrl],
      ["PAN Number", data.panNumber],
      ["Section 12A", data.section12ANumber],
      ["Section 80G", data.section80GNumber],
      ["FCRA Reg. No.", data.fcraRegistrationNo],
    ];

    const col1Width = 150;
    for (const [label, value] of identityRows) {
      const y = doc.y;
      doc.fontSize(9.5).fillColor(muted).font("Helvetica").text(label, doc.page.margins.left, y, { width: col1Width });
      doc.fontSize(9.5).fillColor(ink).font("Helvetica-Bold").text(value, doc.page.margins.left + col1Width, y, {
        width: pageWidth - col1Width,
      });
      doc.moveDown(0.35);
    }

    doc.moveDown(0.8);

    // Section B: Website Eligibility Checklist
    doc.fontSize(12).fillColor(forest).font("Helvetica-Bold").text("B. Website Readiness & Eligibility Checklist");
    doc.moveDown(0.25);
    const auditSubtitle = data.auditDate
      ? `Latest website audit: ${data.auditDate} (Score: ${data.auditScore ?? "—"}/100)${data.httpsEnabled !== null ? ` · HTTPS: ${data.httpsEnabled ? "Active" : "Not HTTPS"}` : ""}`
      : "No website audit completed yet. Run an audit in SEctOr to populate these signals.";
    doc.fontSize(9).fillColor(muted).font("Helvetica").text(auditSubtitle);
    doc.moveDown(0.6);

    for (const check of data.checks) {
      const rowY = doc.y;
      const boxHeight = 26;
      doc.rect(doc.page.margins.left, rowY, pageWidth, boxHeight).fillAndStroke(surface, border);

      const symbol = check.status === "pass" ? "[PASS]" : check.status === "fail" ? "[MISS]" : "[ — ]";
      const symbolColor = check.status === "pass" ? passGreen : check.status === "fail" ? failGrey : muted;

      doc.fontSize(8.5).fillColor(symbolColor).font("Helvetica-Bold").text(symbol, doc.page.margins.left + 10, rowY + 8, { width: 48 });
      doc.fontSize(9.5).fillColor(ink).font("Helvetica-Bold").text(check.label, doc.page.margins.left + 62, rowY + 8, { width: pageWidth - 72 });
      doc.y = rowY + boxHeight + 5;
    }

    doc.moveDown(0.8);

    // Section C: Disclaimer
    doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.margins.left + pageWidth, doc.y).strokeColor(border).lineWidth(0.75).stroke();
    doc.moveDown(0.6);
    doc.fontSize(8).fillColor(muted).font("Helvetica-Oblique").text(FCRA_DISCLAIMER, { lineGap: 2 });
    doc.moveDown(0.8);

    // Footer
    doc.fontSize(8.5).fillColor(muted).font("Helvetica").text(`Prepared by SEctOr · sector.io · ${data.generatedDate}`, { align: "center" });

    doc.end();
  });
}

export async function registerFcraReportRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/organization/fcra-report/pdf",
    {
      preHandler: [authenticate, requireFeature("full_report")],
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
    },
    async (req, reply) => {
      const orgId = req.auth!.organizationId;
      const db = scopedDb(orgId);

      const [org, profile, latestAudit] = await Promise.all([
        db.organization.get(),
        db.organizationProfile.get(),
        db.audits.latest(),
      ]);

      if (!org || !profile) {
        return reply.status(404).send({
          error: "no_profile",
          message: "Complete your organization profile first.",
        });
      }

      const findings = latestAudit ? await db.findings.listByAudit(latestAudit.id) : [];
      const data = buildFcraEligibilityData(org, profile, latestAudit, findings);

      let pdfBuffer: Buffer;
      try {
        pdfBuffer = await renderFcraEligibilityPdf(data);
      } catch (err) {
        req.log.error({ err, organizationId: orgId }, "failed to render FCRA eligibility PDF");
        return reply.status(500).send({
          error: "pdf_render_failed",
          message: "Could not generate report — try again in a moment.",
        });
      }

      const slug = org.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "organization";
      const filename = `sector-eligibility-${slug}-${data.generatedDate}.pdf`;

      req.log.info({ organizationId: orgId, auditDate: data.auditDate }, "generated FCRA eligibility PDF");

      return reply
        .header("content-disposition", `attachment; filename="${filename}"`)
        .header("cache-control", "private, no-store")
        .type("application/pdf")
        .send(pdfBuffer);
    },
  );
}
