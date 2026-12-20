import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditResult } from "@sector/crawler";

// Every worker job, run with the restricted login production uses (packages/db/src/worker-role.ts).
// The owner connection only prepares data and reads the results.
const dir = mkdtempSync(join(tmpdir(), "sector-role-")), org = crypto.randomUUID(), password = "worker-role-test-password";
const ownerUrl = process.env.DATABASE_URL!;
let owner: typeof import("@sector/db"), db: typeof import("@sector/db");

beforeAll(async () => {
  vi.stubEnv("MEDIA_STORAGE_DIR", dir);
  owner = await import("@sector/db");
  const client = await owner.pool.connect();
  try { for (let i = 0; i < 2; i++) await owner.applyWorkerRole(client, { role: "sector_worker_test", password }); } // twice: safe to repeat
  finally { client.release(); }
  await owner.rawDb.insert(owner.schema.organizations).values({ id: org, name: "Role Trust", plan: "pro" });
  await owner.rawDb.insert(owner.schema.organizationProfiles).values({ organizationId: org, websiteUrl: "https://role.example.org/", panNumber: "SECRET1234" });
  const url = new URL(ownerUrl); url.username = "sector_worker_test"; url.password = password;
  vi.stubEnv("DATABASE_URL", url.href);
  (globalThis as { pgPool?: unknown }).pgPool = undefined;
  vi.resetModules();
  db = await import("@sector/db");
  expect((await db.pool.query("SELECT current_user AS me")).rows[0].me).toBe("sector_worker_test");
});
afterAll(async () => {
  await db.pool.end(); rmSync(dir, { recursive: true, force: true });
  await owner.pool.query("TRUNCATE organizations CASCADE"); await owner.pool.query("DROP OWNED BY sector_worker_test"); await owner.pool.query("DROP ROLE sector_worker_test");
  await owner.pool.end(); vi.unstubAllEnvs();
});

describe("the worker's restricted login", () => {
  it("can't read people, sessions, consent, payments, keys or registration numbers, or change content", async () => {
    for (const table of ["users", "sessions", "memberships", "consent_records", "payments", "platform_connections", "password_reset_tokens", "security_event_log", "platform_admins"]) {
      await expect(db.pool.query(`SELECT 1 FROM ${table}`), table).rejects.toThrow(/permission denied/);
    }
    await expect(db.pool.query("SELECT pan_number FROM organization_profiles")).rejects.toThrow(/permission denied/);
    await expect(db.pool.query("UPDATE organizations SET plan = 'pro'")).rejects.toThrow(/permission denied/);
    await expect(db.pool.query("UPDATE content_assets SET status = 'approved'")).rejects.toThrow(/permission denied/);
    await expect(db.pool.query("DELETE FROM reports")).rejects.toThrow(/permission denied/);
    await expect(db.pool.query("CREATE TABLE planted (id int)")).rejects.toThrow(/permission denied/);
  });

  it("monthly score refresh", async () => {
    const { runMonthlyRefresh } = await import("../src/refresh.js");
    const audit = async (url: string) => ({ url, score: 40, runAt: new Date().toISOString(), checks: [{ checkId: "schema", weight: 20, passed: false, detail: "d" }], funderTrust: [] }) as unknown as AuditResult;
    expect(await runMonthlyRefresh(new Date(), audit as never)).toEqual({ refreshed: 1, failed: 0 });
  });

  it("website report: start, failure and finished result", async () => {
    const { runReportJob } = await import("../src/report/run.js");
    const own = owner.scopedDb(org), { report } = await own.reports.admit({ siteUrl: "https://role.invalid/", createdBy: "u" }, 9) as { report: { id: string } };
    await runReportJob({ reportId: report.id, organizationId: org });
    // A site that can't be reached must say so quickly, not after the 8-minute limit.
    expect(await own.reports.findById(report.id)).toMatchObject({ status: "failed", error: expect.stringMatching(/Check your website is online/) });
    await db.scopedDb(org).reports.update(report.id, { status: "done", error: null, summary: {}, html: "<p>", pdf: Buffer.from("x"), finishedAt: new Date() });
    expect((await own.reports.findById(report.id))?.status).toBe("done");
  }, 40_000);

  it("impact report PDF", async () => {
    const { runImpactReportJob } = await import("../src/impact/run.js");
    const own = owner.scopedDb(org);
    const report = await own.impact.reports.create({ kind: "impact", template: "general", periodFrom: "2026-10-01", periodTo: "2026-12-01", params: {}, createdBy: "u",
      snapshot: { kind: "impact", template: "general", organization: { name: "Role Trust" }, periodFrom: "2026-10-01", periodTo: "2026-12-01", programs: [] } });
    await runImpactReportJob({ reportId: report.id, organizationId: org });
    const after = await own.impact.reports.findById(report.id);
    expect(["done", "failed"]).toContain(after?.status); // both outcomes write through the role
    await db.scopedDb(org).impact.reports.update(report.id, { status: "done", html: "<p>", pdf: Buffer.from("x"), finishedAt: new Date() });
  }, 90_000);

  it("research scan", async () => {
    const own = owner.scopedDb(org), worker = db.scopedDb(org).researchAudits, audit = await own.researchAudits.create({ siteUrl: "https://role.example.org/", createdBy: "u" });
    const { runResearchAuditJob } = await import("../src/research/run.js");
    await runResearchAuditJob({ auditId: audit.id, organizationId: org }, { collect: async () => { throw new Error("offline"); }, runAudit: (async () => null) as never });
    expect((await own.researchAudits.findById(audit.id))?.status).toBe("failed");
    await worker.addFindings(audit.id, [{ pillar: "seo", layer: "rules", checkId: "c", result: "pass", evidence: "e", fix: null, effort: null, points: "1" } as never]);
    await worker.update(audit.id, { status: "in_review", platform: "wordpress", seoScore: 1, aioScore: 1, uiuxScore: 1, brandScore: 1, overallScore: 1, layerWeights: {}, pillarWeights: {}, summary: {} } as never);
  }, 60_000);

  it("design export, with a photo and a logo", async () => {
    const { renderMediaJob } = await import("../src/media/run.js"), { emptySlide } = await import("@sector/shared/studio");
    const own = owner.scopedDb(org), png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const file = async (kind: string) => (await own.brandFiles.create({ kind, name: kind, mime: "image/png", data: png, createdBy: "u" }, 9))!.id;
    const made = (await own.studio.create({ kind: "social_post", title: "t", body: "b", createdBy: "u" }, { format: "poster", slides: [{ ...emptySlide("picture"), headline: "Hello", pictureId: await file("photo") }] }, 99, new Date(0)))!;
    await own.studio.approve(made.design.id, made.asset.id, 1, { name: "Role Trust", primary: "#0b6b48", accent: "#f2b84b", logoId: await file("logo") });
    const job = await own.media.create({ assetId: made.asset.id, assetRevision: 1, title: "t", format: "png" });
    await renderMediaJob(org, job.id);
    expect(await own.media.get(job.id)).toMatchObject({ status: "done", error: null });
  }, 60_000);
});
