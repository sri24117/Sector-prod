import { mkdir, mkdtemp, rename, rm, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import { scopedDb } from "@sector/db";
import { mediaFile } from "@sector/shared/media-file";
import { fillSvgTemplate } from "./svg-template.js";
import { runFfmpeg } from "./ffmpeg.js";
import { DesignError, renderDesign } from "./design.js";

const defaultTemplate = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#113f34"/><rect x="84" y="122" width="90" height="9" fill="#d6ec85"/><text font-family="sans-serif" font-size="32" fill="#e8f1cf" id="organization"><tspan x="84" y="230"></tspan></text><text font-family="sans-serif" font-size="60" font-weight="bold" fill="white" id="headline"><tspan x="84" y="440"></tspan></text></svg>';

export async function renderMediaJob(orgId: string, jobId: string) {
  const db = scopedDb(orgId);
  const job = await db.media.get(jobId);
  if (!job || ["done", "failed"].includes(job.status)) return;
  let temp: string | undefined;
  try {
    await db.media.update(job.id, "running");
    const [org, asset] = await Promise.all([db.organization.get(), db.contentAssets.findById(job.assetId)]);
    if (!org || !asset || asset.revision !== job.assetRevision || asset.status === "draft") throw new Error("Content changed");
    const design = await db.studio.forAsset(asset.id);
    if (design) {
      await mkdir(dirname(mediaFile(job.id, job.format)), {recursive:true});
      temp = await mkdtemp(join(dirname(mediaFile(job.id, job.format)), "render-"));
      const browser = await chromium.launch({chromiumSandbox:true});
      let names: string[];
      try { names = await renderDesign(db, browser, design, temp); } finally { await browser.close(); }
      for (const [i, name] of names.entries()) await rename(join(temp, name), mediaFile(job.id, job.format, i + 1));
      await db.media.update(job.id, "done");
      return;
    }
    const template = process.env.MEDIA_TEMPLATE_SVG ? await readFile(process.env.MEDIA_TEMPLATE_SVG, "utf8") : defaultTemplate;
    const svg = fillSvgTemplate(template, [
      {id:"organization", kind:"text", maxCharsPerLine:42, maxLines:2, lineHeight:44},
      {id:"headline", kind:"text", maxCharsPerLine:23, maxLines:6, lineHeight:76}
    ], { organization: org.name, headline: asset.title });
    const path = mediaFile(job.id, job.format);
    await mkdir(dirname(path), {recursive:true});
    temp = await mkdtemp(join(dirname(path), "render-"));
    const browser = await chromium.launch({chromiumSandbox:true});
    try {
      const page = await browser.newPage({viewport:{width:1080,height:1080}, javaScriptEnabled:false, offline:true});
      await page.route("**/*", route => route.abort());
      await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;"><style>body{margin:0}svg{display:block;width:1080px;height:1080px}</style>' + svg);
      await page.screenshot({path:join(temp,"card.png"), timeout:20000});
    } finally { await browser.close(); }
    if (job.format === "mp4") {
      const result = await runFfmpeg(["-hide_banner","-nostdin","-protocol_whitelist","file,pipe","-loop","1","-i","card.png","-vf","fade=t=in:st=0:d=0.45,fade=t=out:st=5.5:d=0.5","-t","6","-r","24","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart","card.mp4"],temp);
      if (!result.ok) throw new Error("Video encoding failed");
    }
    await rename(join(temp,"card." + job.format),path);
    await db.media.update(job.id,"done");
  } catch (err) {
    console.error("Media render failed", jobId, err instanceof Error ? err.message : "render error");
    await db.media.update(job.id, "failed", err instanceof DesignError ? err.message : "Could not render the card. Check that the approved title fits the template and the worker has Chromium and FFmpeg.");
  } finally { if (temp) await rm(temp, {recursive:true,force:true}); }
}

