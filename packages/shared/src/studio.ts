// The design studio's one template (ADR-0008). The web app draws its preview with this function and
// the worker renders the exported file with it, so what a team approves is what it downloads.
// No imports on purpose: the browser loads this file directly (`@sector/shared/studio`).

export type DesignFormat = "poster" | "carousel" | "reel";
export type Layout = "picture" | "statement" | "number";
export interface Slide { layout: Layout; headline: string; body: string; figure: string; pictureId: string | null; pictureIdea: string }
export interface BrandLook { name: string; primary: string; accent: string; logoId: string | null }

export const FORMATS: Readonly<Record<DesignFormat, { label: string; width: number; height: number; minSlides: number; maxSlides: number; file: "png" | "mp4" }>> = {
  poster: { label: "Poster", width: 1080, height: 1350, minSlides: 1, maxSlides: 1, file: "png" },
  carousel: { label: "Carousel", width: 1080, height: 1350, minSlides: 2, maxSlides: 8, file: "png" },
  reel: { label: "Reel", width: 1080, height: 1920, minSlides: 2, maxSlides: 6, file: "mp4" },
};
export const LAYOUTS: Readonly<Record<Layout, string>> = { picture: "Picture with words", statement: "Words only", number: "Big number" };
/** Characters a slide can hold. The worker also measures the drawn text and refuses to cut it. */
export const TEXT_LIMITS = { headline: 80, body: 180, figure: 12 } as const;
export const REEL_SECONDS_PER_SLIDE = 3;
export const DEFAULT_LOOK = { primary: "#0b6b48", accent: "#f2b84b" } as const;

const HEX = /^#[0-9a-f]{6}$/i;
export const isHexColour = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

/** Reads the brand kit's free-form tokens. Anything missing or malformed falls back to the defaults. */
export function brandLook(name: string, tokens: unknown): BrandLook {
  const t = (tokens && typeof tokens === "object" ? tokens : {}) as Record<string, unknown>;
  return {
    name,
    primary: isHexColour(t.primary) ? t.primary : DEFAULT_LOOK.primary,
    accent: isHexColour(t.accent) ? t.accent : DEFAULT_LOOK.accent,
    logoId: typeof t.logoId === "string" && t.logoId ? t.logoId : null,
  };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
/** Black or white, whichever reads better on the brand colour. */
export const inkOn = (background: string) => (contrast("#ffffff", background) >= contrast("#111111", background) ? "#ffffff" : "#111111");

/** Files a slide set draws from, without repeats. */
export const pictureIds = (slides: readonly Slide[]) => [...new Set(slides.flatMap((s) => (s.pictureId ? [s.pictureId] : [])))];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const DATA_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const safeImage = (v: string | null | undefined) => (v && DATA_IMAGE.test(v) ? v : null);

export interface SlideView {
  format: DesignFormat; slide: Slide; index: number; total: number; look: BrandLook;
  /** data: URIs only; anything else is ignored. */
  picture: string | null; logo: string | null;
  /** Reels move the picture behind still words, so the worker draws the two layers separately. */
  layer?: "all" | "picture" | "words";
}

/** A complete HTML page for one slide. No scripts and no outside files. */
export function slideHtml(view: SlideView): string {
  const { format, slide, look, index, total } = view, layer = view.layer ?? "all";
  const { width, height } = FORMATS[format];
  const primary = isHexColour(look.primary) ? look.primary : DEFAULT_LOOK.primary;
  const accent = isHexColour(look.accent) ? look.accent : DEFAULT_LOOK.accent;
  const picture = slide.layout === "picture" ? safeImage(view.picture) : null, logo = safeImage(view.logo);
  // Posters and carousels give the picture its own area; a reel fills the screen with it.
  const split = !!picture && format !== "reel", full = !!picture && format === "reel";
  const ink = full ? "#ffffff" : inkOn(primary);
  // The accent is only used for words when it is readable on the brand colour.
  const figureInk = !full && contrast(accent, primary) >= 3 ? accent : ink;
  const headline = slide.headline.trim(), body = slide.body.trim(), figure = slide.layout === "number" ? slide.figure.trim() : "";
  const size = split ? (headline.length > 50 ? 56 : 66) : headline.length > 60 ? 72 : headline.length > 30 ? 84 : 100;
  // Indian scripts stack marks above and below the line, so they need more room.
  const latin = [...headline].every((c) => { const code = c.codePointAt(0)!; return code < 0x250 || (code >= 0x2000 && code < 0x20d0); });
  const pictureTop = split ? Math.round(height * 0.52) : 0;
  const background = layer === "words" && full ? "transparent" : primary;
  const image = picture && layer !== "words" ? `<img class="pic" alt="" src="${picture}">` : "";
  const words = layer === "picture" ? "" : `
${full ? '<div class="shade"></div>' : ""}
<main id="words"><div class="rule"></div>
${figure ? `<p class="figure">${esc(figure)}</p>` : ""}
${headline ? `<h1>${esc(headline)}</h1>` : ""}
${body ? `<p class="body">${esc(body)}</p>` : ""}</main>
<footer>${logo ? `<span class="logo"><img alt="" src="${logo}"></span>` : ""}<span class="name">${esc(look.name)}</span>${format === "carousel" && total > 1 ? `<span class="count">${index + 1} / ${total}</span>` : ""}</footer>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>
*{box-sizing:border-box;margin:0}
html,body{width:${width}px;height:${height}px;overflow:hidden;background:${background}}
body{position:relative;color:${ink};font-family:"Public Sans","Noto Sans","Noto Sans Devanagari","Noto Sans Telugu","Noto Sans Tamil","Noto Sans Kannada","Noto Sans Bengali","Nirmala UI",system-ui,sans-serif}
.pic{position:absolute;left:0;top:0;width:100%;height:${split ? `${pictureTop}px` : "100%"};object-fit:cover}
.shade{position:absolute;inset:0;background:linear-gradient(to bottom,rgba(0,0,0,.12) 25%,rgba(0,0,0,.82) 78%)}
main{position:absolute;left:84px;right:84px;top:${split ? pictureTop + 56 : 96}px;bottom:${format === "reel" ? 350 : 176}px;display:flex;flex-direction:column;gap:28px;justify-content:${full ? "flex-end" : split ? "flex-start" : "center"}}
main>*{flex:none}
.rule{width:96px;height:10px;background:${accent}}
h1{font-size:${size}px;line-height:${latin ? "1.16" : "1.42"};font-weight:700;letter-spacing:${latin ? "-.015em" : "0"};overflow-wrap:break-word;text-wrap:balance}
.body{font-size:${split ? 36 : 42}px;line-height:1.42;overflow-wrap:break-word}
.figure{font-size:${figure.length > 7 ? 150 : 220}px;line-height:1;font-weight:800;letter-spacing:-.03em;color:${figureInk}}
footer{position:absolute;left:84px;right:84px;bottom:${format === "reel" ? 210 : 64}px;height:80px;display:flex;align-items:center;gap:22px;font-size:30px;font-weight:600}
.logo{flex:none;height:80px;max-width:220px;padding:10px;border-radius:12px;background:#fff;display:flex}
.logo img{height:60px;max-width:200px;object-fit:contain}
.name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.count{flex:none;font-weight:500}
</style></head><body>${image}${words}</body></html>`;
}

export const emptySlide = (layout: Layout = "statement"): Slide => ({ layout, headline: "", body: "", figure: "", pictureId: null, pictureIdea: "" });
