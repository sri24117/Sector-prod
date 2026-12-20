import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { mediaFile } from "@sector/shared/media-file";
import { emptySlide, type Slide } from "@sector/shared/studio";
import { renderMediaJob } from "../src/media/run.js";

// Real Chromium and FFmpeg. Set DESIGN_SAMPLES to a folder to keep the files and look at them.
const dir = mkdtempSync(join(tmpdir(), "sector-design-test-"));
const A = crypto.randomUUID(), B = crypto.randomUUID();
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const look = { name: "Asha Trust", primary: "#0b6b48", accent: "#f2b84b", logoId: null as string | null };
const slide = (over: Partial<Slide>): Slide => ({ ...emptySlide(), ...over });
let photo: string, logo: string;

async function file(org: string, kind: string, css: string, width: number, height: number) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<body style="margin:0;height:100vh;background:${css}"></body>`);
  const data = await page.screenshot(); await browser.close();
  return (await scopedDb(org).brandFiles.create({ kind, name: kind, mime: "image/png", data, createdBy: "u" }, 10))!.id;
}
async function job(format: "poster" | "carousel" | "reel", slides: Slide[], approved = true) {
  const db = scopedDb(A), made = (await db.studio.create({ kind: "social_post", title: "t", body: "b", createdBy: "u" }, { format, slides }, 100, new Date(0)))!;
  if (approved) await db.studio.approve(made.design.id, made.asset.id, 1, { ...look, logoId: logo });
  return (await db.media.create({ assetId: made.asset.id, assetRevision: 1, title: "t", format: format === "reel" ? "mp4" : "png", pages: format === "carousel" ? slides.length : 1 })).id;
}
const result = async (id: string) => (await scopedDb(A).media.get(id))!;
const size = (path: string) => { const png = readFileSync(path); return [png.readUInt32BE(16), png.readUInt32BE(20)]; };
const keep = (path: string, name: string) => { const out = process.env.DESIGN_SAMPLES; if (out) { mkdirSync(out, { recursive: true }); copyFileSync(path, join(out, name)); } };

beforeAll(async () => {
  vi.stubEnv("MEDIA_STORAGE_DIR", dir);
  await rawDb.insert(schema.organizations).values([{ id: A, name: "Asha Trust" }, { id: B, name: "Other" }]);
  photo = await file(A, "photo", "linear-gradient(160deg,#f7d9a8,#c96f3b 55%,#3d2a1e)", 1200, 900);
  logo = await file(A, "logo", "radial-gradient(circle,#0b6b48 60%,#fff 61%)", 200, 120);
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); await pool.query("TRUNCATE organizations CASCADE"); await pool.end(); });

describe("design exports", () => {
  it("draws a poster, and every slide of a carousel, at full size", async () => {
    const poster = await job("poster", [slide({ layout: "picture", pictureId: photo, headline: "Every child can read by ten", body: "Our reading room in Warangal opens its doors on 5 January." })]);
    await renderMediaJob(A, poster);
    expect(await result(poster)).toMatchObject({ status: "done", error: null });
    expect(size(mediaFile(poster, "png"))).toEqual([1080, 1350]);
    keep(mediaFile(poster, "png"), "poster.png");
    const carousel = await job("carousel", [
      slide({ headline: "What changed for 120 children this year", body: "Four months of evening reading, one room at a time." }),
      slide({ layout: "number", figure: "120", headline: "children read with us every week" }),
      slide({ headline: "ప్రతి బిడ్డ చదవగలగాలి", body: "हर बच्चा पढ़ सके, इसके लिए हमारे साथ जुड़ें।" }),
    ]);
    await renderMediaJob(A, carousel);
    expect((await result(carousel)).status).toBe("done");
    for (const n of [1, 2, 3]) { expect(size(mediaFile(carousel, "png", n))).toEqual([1080, 1350]); keep(mediaFile(carousel, "png", n), `carousel-${n}.png`); }
    expect(readdirSync(dir).filter((name) => name.startsWith("render-"))).toEqual([]);
  }, 90_000);

  it.skipIf(!hasFfmpeg)("makes a reel of the right size and length from pictures and words", async () => {
    const id = await job("reel", [slide({ layout: "picture", pictureId: photo, headline: "Evenings in the reading room" }), slide({ layout: "number", figure: "120", headline: "children every week" }), slide({ layout: "picture", pictureId: photo, headline: "Come and read with us", body: "Open every day from 5 pm." })]);
    await renderMediaJob(A, id);
    expect(await result(id)).toMatchObject({ status: "done", error: null });
    const probe = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,codec_name:format=duration", "-of", "json", mediaFile(id, "mp4")]).stdout.toString());
    expect(probe.streams[0]).toMatchObject({ width: 1080, height: 1920, codec_name: "h264" });
    expect(Number(probe.format.duration)).toBeCloseTo(8, 0); // three slides of 3 s, two half-second fades
    keep(mediaFile(id, "mp4"), "reel.mp4");
  }, 180_000);

  it("refuses words that don't fit, instead of cutting them", async () => {
    const id = await job("poster", [slide({ layout: "picture", pictureId: photo, headline: "W".repeat(80), body: "W".repeat(180) })]);
    await renderMediaJob(A, id);
    expect(await result(id)).toMatchObject({ status: "failed", error: expect.stringMatching(/slide 1 don't fit/) });
    expect(existsSync(mediaFile(id, "png"))).toBe(false);
    // A reel's words sit at the bottom, so too many of them run off the top.
    const reel = await job("reel", [slide({ layout: "picture", pictureId: photo, headline: "W".repeat(80), body: "W ".repeat(400) }), slide({ headline: "End" })]);
    await renderMediaJob(A, reel);
    expect(await result(reel)).toMatchObject({ status: "failed", error: expect.stringMatching(/slide 1 don't fit/) });
  }, 60_000);

  it("won't draw an unapproved design, or another organization's picture", async () => {
    const draft = await job("poster", [slide({ headline: "Draft" })], false);
    await renderMediaJob(A, draft);
    expect((await result(draft)).status).toBe("failed");
    const theirs = await file(B, "photo", "#123456", 50, 50);
    const id = await job("poster", [slide({ layout: "picture", pictureId: theirs, headline: "Not ours" })]);
    await renderMediaJob(A, id);
    expect(await result(id)).toMatchObject({ status: "failed", error: expect.stringMatching(/no longer in your library/) });
  }, 60_000);
});
