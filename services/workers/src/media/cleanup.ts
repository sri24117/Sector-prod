import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { mediaDir } from "@sector/shared/media-file";

// Finished exports can be made again from the approved content, so they are only kept for a while.
// Touches nothing but files this worker names itself: <job id>[-slide].png|mp4 and leftover render-* folders.

const DAY_MS = 24 * 60 * 60_000;
const DEFAULT_RETENTION_DAYS = 30;
const EXPORT = /^[0-9a-f-]{36}(-\d{1,2})?\.(png|mp4)$/i;

export function retentionDays(value = process.env.MEDIA_RETENTION_DAYS): number {
  return value && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : DEFAULT_RETENTION_DAYS;
}

/** Deletes expired exports and render folders a crashed job left behind. Returns how many were removed. */
export async function removeExpiredMedia(now = Date.now(), days = retentionDays()): Promise<number> {
  const dir = mediaDir();
  const names = await readdir(dir).catch((err: NodeJS.ErrnoException) => { if (err.code === "ENOENT") return []; throw err; });
  let removed = 0;
  for (const name of names) {
    const maxAge = EXPORT.test(name) ? days * DAY_MS : name.startsWith("render-") ? DAY_MS : null;
    if (maxAge === null) continue;
    const path = join(dir, name);
    const info = await stat(path).catch(() => null);
    if (!info || now - info.mtimeMs <= maxAge) continue;
    await rm(path, { recursive: true, force: true });
    removed++;
  }
  return removed;
}
