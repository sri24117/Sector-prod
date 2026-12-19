import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

export function mediaDir() {
  const dir = process.env.MEDIA_STORAGE_DIR || (process.env.NODE_ENV !== "production" && join(tmpdir(), "sector-mvp-media"));
  if (!dir) throw new Error("Set MEDIA_STORAGE_DIR for the API and worker");
  return resolve(dir);
}

export function mediaFile(id: string, format: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id) || (format !== "png" && format !== "mp4")) throw new Error("Invalid media file");
  return join(mediaDir(), id + "." + format);
}

