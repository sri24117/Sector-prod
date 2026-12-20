import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { mediaFile } from "@sector/shared/media-file";
import { renderMediaJob } from "../src/media/run.js";
import { removeExpiredMedia, retentionDays } from "../src/media/cleanup.js";

// Real Chromium (and FFmpeg when installed) into a throwaway folder.
const dir = mkdtempSync(join(tmpdir(), "sector-media-test-"));
const A = crypto.randomUUID(), B = crypto.randomUUID();
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

async function makeJob(format: "png" | "mp4", title = "Every child can read by ten") {
  const [asset] = await rawDb.insert(schema.contentAssets).values({ organizationId: A, kind: "social_post", title, body: "b", status: "approved", createdBy: "u" }).returning();
  const job = await scopedDb(A).media.create({ assetId: asset!.id, assetRevision: asset!.revision, title, format });
  return { jobId: job.id, assetId: asset!.id };
}
const status = async (id: string) => (await scopedDb(A).media.get(id))!;

beforeAll(async () => {
  vi.stubEnv("MEDIA_STORAGE_DIR", dir); vi.stubEnv("MEDIA_TEMPLATE_SVG", "");
  await rawDb.insert(schema.organizations).values([{ id: A, name: "Asha Trust" }, { id: B, name: "Other" }]);
});
afterAll(async () => {
  vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true });
  await pool.query("TRUNCATE organizations CASCADE"); await pool.end();
});

describe("renderMediaJob", () => {
  it("renders an approved headline to a 1080 square PNG and leaves no temporary folder", async () => {
    const { jobId } = await makeJob("png");
    await renderMediaJob(A, jobId);
    expect(await status(jobId)).toMatchObject({ status: "done", error: null });
    const png = readFileSync(mediaFile(jobId, "png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1080]);
    expect(readdirSync(dir).filter((n) => n.startsWith("render-"))).toEqual([]);
  }, 60_000);

  it.skipIf(!hasFfmpeg)("renders an MP4", async () => {
    const { jobId } = await makeJob("mp4");
    await renderMediaJob(A, jobId);
    expect((await status(jobId)).status).toBe("done");
    expect(readFileSync(mediaFile(jobId, "mp4")).subarray(4, 8).toString()).toBe("ftyp");
  }, 120_000);

  it("fails with a plain message when the title does not fit, and when the content changed after queueing", async () => {
    const long = await makeJob("png", "word ".repeat(60).trim());
    await renderMediaJob(A, long.jobId);
    expect(await status(long.jobId)).toMatchObject({ status: "failed", error: expect.stringMatching(/could not render/i) });
    const edited = await makeJob("png");
    await pool.query("UPDATE content_assets SET revision = 2 WHERE id = $1", [edited.assetId]);
    await renderMediaJob(A, edited.jobId);
    expect((await status(edited.jobId)).status).toBe("failed");
    expect(existsSync(mediaFile(edited.jobId, "png"))).toBe(false);
  }, 60_000);

  it("CROSS-TENANT: a job id under another organization renders nothing", async () => {
    const { jobId } = await makeJob("png");
    await renderMediaJob(B, jobId);
    expect((await status(jobId)).status).toBe("queued");
    expect(existsSync(mediaFile(jobId, "png"))).toBe(false);
  });
});

describe("removeExpiredMedia", () => {
  it("removes only expired exports and abandoned render folders", async () => {
    const sweep = mkdtempSync(join(dir, "sweep-"));
    vi.stubEnv("MEDIA_STORAGE_DIR", sweep);
    try {
      const age = (name: string, days: number) => { const t = Date.now() / 1000 - days * 86_400; utimesSync(join(sweep, name), t, t); };
      const old = `${crypto.randomUUID()}.mp4`, recent = `${crypto.randomUUID()}.png`;
      for (const name of [old, recent, "keep.txt"]) writeFileSync(join(sweep, name), "x");
      mkdirSync(join(sweep, "render-old")); mkdirSync(join(sweep, "render-live"));
      age(old, 31); age(recent, 29); age("keep.txt", 400); age("render-old", 2);
      expect(await removeExpiredMedia(Date.now(), 30)).toBe(2);
      expect(readdirSync(sweep).sort()).toEqual([recent, "keep.txt", "render-live"].sort());
    } finally { vi.stubEnv("MEDIA_STORAGE_DIR", dir); }
  });

  it("does nothing before the first export, and ignores an unusable retention setting", async () => {
    vi.stubEnv("MEDIA_STORAGE_DIR", join(dir, "missing"));
    try { expect(await removeExpiredMedia()).toBe(0); } finally { vi.stubEnv("MEDIA_STORAGE_DIR", dir); }
    expect([retentionDays("7"), retentionDays("0"), retentionDays("-1"), retentionDays("abc"), retentionDays("")]).toEqual([7, 30, 30, 30, 30]);
  });
});
