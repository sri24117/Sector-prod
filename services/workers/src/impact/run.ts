import { scopedDb } from "@sector/db";
import type { ImpactSnapshot } from "@sector/shared/impact";
import { startGuardedProxy } from "../report/proxy.js";
import { launchBrowser, renderPdf } from "../report/collect.js";
import { workerBrand } from "../report/brand.js";
import { renderImpactHtml } from "./render.js";

// One impact or donor report PDF (job name "impact-report" on the "report" queue). Renders only the
// snapshot frozen by the API; the page loads nothing from the network, but the browser still runs
// behind the guarded proxy like every other browser this worker starts. Never throws.

const IMPACT_TIMEOUT_MS = 3 * 60_000;

export async function runImpactReportJob(job: { reportId: string; organizationId: string }): Promise<void> {
  const db = scopedDb(job.organizationId);
  const report = await db.impact.reports.findById(job.reportId);
  if (!report || report.status === "done" || report.status === "failed") return;
  await db.impact.reports.update(job.reportId, { status: "running" });
  try {
    const brand = workerBrand();
    const snapshot = report.snapshot as ImpactSnapshot;
    const html = renderImpactHtml(snapshot, brand);
    const proxy = await startGuardedProxy();
    const browser = await launchBrowser(proxy);
    try {
      const label = `${brand.name} ${snapshot.kind === "impact" ? "impact report" : snapshot.template === "csr" ? "CSR report" : "donor report"}`;
      const pdf = await Promise.race([
        renderPdf(browser, html, label),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), IMPACT_TIMEOUT_MS).unref()),
      ]);
      await db.impact.reports.update(job.reportId, { status: "done", html, pdf, finishedAt: new Date() });
    } finally {
      await browser.close().catch(() => undefined);
      await proxy.close().catch(() => undefined);
    }
  } catch (err) {
    console.error(`impact report ${job.reportId} failed:`, err instanceof Error ? err.message : err);
    await db.impact.reports.update(job.reportId, { status: "failed", error: "We could not finish this report. Try again in a few minutes.", finishedAt: new Date() });
  }
}
