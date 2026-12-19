import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";

// Deploy readiness: compares the migrations committed in packages/db/drizzle with the ones
// the database has recorded. A database that answers "SELECT 1" can still be missing tables
// the code needs (the 2026-12-19 audit found exactly that), so readiness checks both.

interface Journal { entries: { tag: string; when: number }[] }

let journal: Journal | undefined;
function committed(): Journal["entries"] {
  journal ??= JSON.parse(readFileSync(fileURLToPath(new URL("../drizzle/meta/_journal.json", import.meta.url)), "utf8")) as Journal;
  return journal.entries;
}

export interface MigrationStatus { expected: number; applied: number; pending: string[] }

export async function migrationStatus(pool: Pick<Pool, "query">): Promise<MigrationStatus> {
  const entries = committed();
  let appliedAt = new Set<number>();
  try {
    const res = await pool.query<{ created_at: string | number }>("SELECT created_at FROM drizzle.__drizzle_migrations");
    appliedAt = new Set(res.rows.map((r) => Number(r.created_at)));
  } catch (err) {
    // No migrations table yet means nothing has been applied; anything else is a real failure.
    if (!(err instanceof Error && /does not exist/i.test(err.message))) throw err;
  }
  const pending = entries.filter((e) => !appliedAt.has(e.when)).map((e) => e.tag);
  return { expected: entries.length, applied: entries.length - pending.length, pending };
}
