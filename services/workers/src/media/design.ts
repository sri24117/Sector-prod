import { join } from "node:path";
import type { Browser } from "playwright";
import type { scopedDb } from "@sector/db";
import { FORMATS, REEL_SECONDS_PER_SLIDE, pictureIds, slideHtml, type BrandLook, type DesignFormat, type Slide, type SlideView } from "@sector/shared/studio";
import { runFfmpeg } from "./ffmpeg.js";

// Draws an approved design (ADR-0008) with the template the web preview uses: PNGs for posters and
// carousels, a silent MP4 for reels. Pictures come from this organization's own files as data: URIs.

/** A problem the team can fix. Its message is shown to them. */
export class DesignError extends Error {}

export interface ApprovedDesign { format: string; slides: Slide[]; approvedBrand: BrandLook | null }

const FADE_SECONDS = 0.5, FPS = 30;

/** Slides dissolve into each other; a full-screen picture drifts slowly behind still words. */
export function reelArgs(slides: { hasPicture: boolean }[], output: string): string[] {
  const { width, height } = FORMATS.reel, frames = REEL_SECONDS_PER_SLIDE * FPS;
  const args = ["-hide_banner", "-nostdin", "-y", "-protocol_whitelist", "file,pipe"], filter: string[] = [];
  let input = 0;
  slides.forEach(({ hasPicture }, i) => {
    if (hasPicture) {
      args.push("-i", `picture-${i}.png`, "-loop", "1", "-framerate", String(FPS), "-t", String(REEL_SECONDS_PER_SLIDE), "-i", `words-${i}.png`);
      // Zooming a double-size copy keeps the movement smooth.
      filter.push(`[${input}:v]scale=${width * 2}:${height * 2},zoompan=z='1+0.07*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${FPS}[p${i}]`,
        `[p${i}][${input + 1}:v]overlay=shortest=1,format=yuv420p,setsar=1,settb=AVTB[s${i}]`);
      input += 2;
    } else {
      args.push("-loop", "1", "-framerate", String(FPS), "-t", String(REEL_SECONDS_PER_SLIDE), "-i", `words-${i}.png`);
      filter.push(`[${input}:v]format=yuv420p,setsar=1,settb=AVTB[s${i}]`);
      input += 1;
    }
  });
  let last = "s0";
  for (let i = 1; i < slides.length; i++) {
    const next = i === slides.length - 1 ? "out" : `x${i}`;
    filter.push(`[${last}][s${i}]xfade=transition=fade:duration=${FADE_SECONDS}:offset=${(i * (REEL_SECONDS_PER_SLIDE - FADE_SECONDS)).toFixed(2)}[${next}]`);
    last = next;
  }
  return [...args, "-filter_complex", filter.join(";"), "-map", `[${last}]`, "-r", String(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output];
}

/** Writes the design's files into `dir` and returns their names in slide order. */
export async function renderDesign(db: ReturnType<typeof scopedDb>, browser: Browser, design: ApprovedDesign, dir: string): Promise<string[]> {
  const format = design.format as DesignFormat, look = design.approvedBrand;
  if (!look) throw new DesignError("Approve this design again before making the file.");
  const dataUri = async (id: string) => {
    const file = await db.brandFiles.get(id);
    if (!file?.data || !file.mime.startsWith("image/")) throw new DesignError("A picture in this design is no longer in your library. Choose another one.");
    return `data:${file.mime};base64,${file.data.toString("base64")}`;
  };
  const pictures = new Map<string, string>();
  for (const id of pictureIds(design.slides.filter((s) => s.layout === "picture"))) pictures.set(id, await dataUri(id));
  const logo = look.logoId ? await dataUri(look.logoId) : null;

  const { width, height } = FORMATS[format];
  const page = await browser.newPage({ viewport: { width, height }, javaScriptEnabled: false, offline: true });
  await page.route("**/*", (route) => route.abort());
  const draw = async (view: SlideView, name: string) => {
    await page.setContent(slideHtml(view));
    if (view.layer !== "picture") {
      // Compares the text blocks with their area. scrollHeight would miss words pushed off the top of a reel.
      const fits = await page.locator("#words").evaluate((el) => {
        const area = el.getBoundingClientRect();
        return Array.from(el.children).every((child) => { const box = child.getBoundingClientRect(); return box.top >= area.top - 1 && box.bottom <= area.bottom + 1 && child.scrollWidth <= child.clientWidth + 1; });
      });
      if (!fits) throw new DesignError(`The words on slide ${view.index + 1} don't fit. Shorten them, then approve the design again.`);
    }
    await page.screenshot({ path: join(dir, name), omitBackground: view.layer === "words", timeout: 20_000 });
  };
  const view = (slide: Slide, index: number): SlideView => ({ format, slide, index, total: design.slides.length, look, logo, picture: slide.layout === "picture" && slide.pictureId ? pictures.get(slide.pictureId)! : null });

  if (format !== "reel") {
    const names = design.slides.map((_, i) => `slide-${i + 1}.png`);
    for (const [i, slide] of design.slides.entries()) await draw(view(slide, i), names[i]!);
    return names;
  }
  const layers = design.slides.map((slide, i) => view(slide, i));
  for (const [i, v] of layers.entries()) {
    if (v.picture) await draw({ ...v, layer: "picture" }, `picture-${i}.png`);
    await draw({ ...v, layer: "words" }, `words-${i}.png`);
  }
  const result = await runFfmpeg(reelArgs(layers.map((v) => ({ hasPicture: !!v.picture })), "reel.mp4"), dir);
  if (!result.ok) throw new Error(`Reel encoding failed: ${result.stderrTail.slice(-400)}`);
  return ["reel.mp4"];
}
