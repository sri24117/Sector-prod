// Fills a design template exported from Figma as SVG (packages/connectors/src/figma). Pro design step,
// build plan 2026-12-19 section 3. Convention for template designers:
//   - name each text layer exactly after its slot: headline, body, cta, org_name (Figma keeps the name as the id)
//   - make the logo a plain rectangle named logo; it is swapped for the NGO's logo, kept inside the rectangle
// Text is wrapped to the slot's limits and refused when too long: never silently overflowed or cut.

export interface TextSlot { id: string; kind: "text"; maxCharsPerLine: number; maxLines: number; lineHeight?: number }
export interface ImageSlot { id: string; kind: "image" }
export type Slot = TextSlot | ImageSlot;

export class TemplateError extends Error {
  readonly code: "unsafe_template" | "missing_slot" | "too_long" | "bad_image";
  constructor(code: TemplateError["code"], message: string) { super(message); this.name = "TemplateError"; this.code = code; }
}

const xmlText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Refuses anything that could run code or load from the network once rendered. */
export function assertSafeSvg(svg: string): void {
  if (/<script\b|<foreignObject\b|\son[a-z]+\s*=|javascript:|<!ENTITY|<iframe\b/i.test(svg)) throw new TemplateError("unsafe_template", "The template contains scripts or embedded pages.");
  if (/(?:xlink:)?href\s*=\s*["'](?!#|data:image\/(?:png|jpeg|webp);base64,)/i.test(svg)) throw new TemplateError("unsafe_template", "The template links to outside files. Embed images in the Figma export instead.");
  if (/url\(\s*["']?(?!#)/i.test(svg)) throw new TemplateError("unsafe_template", "The template loads outside resources through CSS.");
}

/** Word-wraps to at most maxLines lines of maxCharsPerLine; null when it does not fit. */
export function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] | null {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ([...w].length > maxCharsPerLine) return null;
    const next = line ? `${line} ${w}` : w;
    if ([...next].length <= maxCharsPerLine) { line = next; continue; }
    lines.push(line); line = w;
  }
  if (line) lines.push(line);
  return lines.length <= maxLines ? lines : null;
}

function fillText(svg: string, slot: TextSlot, value: string): string {
  const re = new RegExp(`(<text\\b[^>]*\\bid="${escRe(slot.id)}"[^>]*>)([\\s\\S]*?)(</text>)`);
  const m = re.exec(svg);
  if (!m) throw new TemplateError("missing_slot", `The template has no text layer named ${slot.id}.`);
  const lines = wrapText(value, slot.maxCharsPerLine, slot.maxLines);
  if (!lines) throw new TemplateError("too_long", `The text for ${slot.id} is too long: up to ${slot.maxLines} lines of ${slot.maxCharsPerLine} characters.`);
  const tspans = [...m[2]!.matchAll(/<tspan\b([^>]*)>/g)].map((t) => t[1]!);
  const first = tspans[0] ?? "";
  const x = /\bx="([^"]+)"/.exec(first)?.[1] ?? "0";
  const y0 = Number(/\by="([^"]+)"/.exec(first)?.[1] ?? "0");
  const y1 = Number(/\by="([^"]+)"/.exec(tspans[1] ?? "")?.[1] ?? NaN);
  const lineHeight = slot.lineHeight ?? (Number.isFinite(y1) ? y1 - y0 : 1.25 * Number(/font-size="([\d.]+)"/.exec(m[1]!)?.[1] ?? 16));
  const body = lines.map((l, i) => `<tspan x="${x}" y="${+(y0 + i * lineHeight).toFixed(2)}">${xmlText(l)}</tspan>`).join("");
  return svg.slice(0, m.index) + m[1] + body + m[3] + svg.slice(m.index + m[0].length);
}

function fillImage(svg: string, slot: ImageSlot, dataUri: string): string {
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUri)) throw new TemplateError("bad_image", "The logo must be a PNG, JPEG or WebP image.");
  const re = new RegExp(`<rect\\b[^>]*\\bid="${escRe(slot.id)}"[^>]*/>`);
  const m = re.exec(svg);
  if (!m) throw new TemplateError("missing_slot", `The template has no rectangle named ${slot.id}.`);
  const attr = (n: string) => new RegExp(`\\b${n}="([^"]+)"`).exec(m[0])?.[1] ?? "0";
  const image = `<image id="${slot.id}" x="${attr("x")}" y="${attr("y")}" width="${attr("width")}" height="${attr("height")}" preserveAspectRatio="xMidYMid meet" href="${dataUri}"/>`;
  return svg.slice(0, m.index) + image + svg.slice(m.index + m[0].length);
}

/** Fills every slot. Every slot needs a value: a template is never published half-filled. */
export function fillSvgTemplate(svg: string, slots: readonly Slot[], values: Readonly<Record<string, string>>): string {
  assertSafeSvg(svg);
  let out = svg;
  for (const slot of slots) {
    const v = values[slot.id];
    if (v === undefined || v.trim() === "") throw new TemplateError("missing_slot", `No value for ${slot.id}.`);
    out = slot.kind === "text" ? fillText(out, slot, v) : fillImage(out, slot, v);
  }
  return out;
}
