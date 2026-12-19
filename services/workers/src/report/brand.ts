import { readFileSync } from "node:fs";
import { extname } from "node:path";

// The name, logo and contact line printed on every report (website, impact and donor reports).
// Set in the worker's environment only; nothing here comes from a customer or a web request.
//   REPORT_BRAND_NAME      e.g. "SEctOr" (default)
//   REPORT_BRAND_LOGO      path to an .svg, .png or .jpg file on the worker, at most 200 KB
//   REPORT_BRAND_CONTACT   one line, e.g. "sector.example · hello@sector.example"
//   REPORT_DONE_FOR_YOU    one line; when set, the website report offers to make the fixes for the NGO
// The logo is embedded as a data: image, which the report CSP already allows (no remote fetch).

export interface Brand {
  name: string;
  logoDataUri: string | null;
  contact: string | null;
  doneForYou: string | null;
}

export const DEFAULT_BRAND: Brand = { name: "SEctOr", logoDataUri: null, contact: null, doneForYou: null };
export const MAX_LOGO_BYTES = 200 * 1024;

const MIME: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };

/** A data: URI for the logo, or an error message saying why it cannot be used. */
export function logoDataUri(path: string, bytes: Buffer): { uri: string } | { error: string } {
  const mime = MIME[extname(path).toLowerCase()];
  if (!mime) return { error: "The report logo must be an .svg, .png or .jpg file." };
  if (bytes.length === 0) return { error: "The report logo file is empty." };
  if (bytes.length > MAX_LOGO_BYTES) return { error: `The report logo is larger than ${MAX_LOGO_BYTES / 1024} KB.` };
  const ok = mime === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : mime === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8
    : /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(bytes.subarray(0, 4096).toString("utf8"));
  if (!ok) return { error: "The report logo file does not match its extension." };
  return { uri: `data:${mime};base64,${bytes.toString("base64")}` };
}

const line = (v: string | undefined, max: number) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

export function loadBrand(env: Record<string, string | undefined> = process.env, read: (p: string) => Buffer = (p) => readFileSync(p), warn: (m: string) => void = console.warn): Brand {
  let logo: string | null = null;
  if (env.REPORT_BRAND_LOGO) {
    try {
      const res = logoDataUri(env.REPORT_BRAND_LOGO, read(env.REPORT_BRAND_LOGO));
      if ("uri" in res) logo = res.uri; else warn(`${res.error} Reports will use the plain name.`);
    } catch {
      warn("The report logo file could not be read. Reports will use the plain name.");
    }
  }
  return {
    name: line(env.REPORT_BRAND_NAME, 60) ?? DEFAULT_BRAND.name,
    logoDataUri: logo,
    contact: line(env.REPORT_BRAND_CONTACT, 160),
    doneForYou: line(env.REPORT_DONE_FOR_YOU, 200),
  };
}

let cached: Brand | undefined;
/** The brand for this worker process, read once. */
export function workerBrand(): Brand {
  return (cached ??= loadBrand());
}
