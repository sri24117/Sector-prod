import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

export function mediaDir() {
  const dir = process.env.MEDIA_STORAGE_DIR || (process.env.NODE_ENV !== "production" && join(tmpdir(), "sector-mvp-media"));
  if (!dir) throw new Error("Set MEDIA_STORAGE_DIR for the API and worker");
  return resolve(dir);
}

/** Slide 1 keeps the plain name; a carousel's later slides add their number. */
export function mediaFile(id: string, format: string, slide = 1) {
  if (!/^[0-9a-f-]{36}$/i.test(id) || (format !== "png" && format !== "mp4") || !Number.isInteger(slide) || slide < 1 || slide > 20) throw new Error("Invalid media file");
  return join(mediaDir(), id + (slide > 1 ? "-" + slide : "") + "." + format);
}

