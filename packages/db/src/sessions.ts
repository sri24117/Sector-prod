import { and, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { rawDb, schema } from "./client.js";
import type { SessionRevokeReason } from "./schema.js";

// Session revocation (docs/specs/database.md §4). Sessions belong to a user, not an organization,
// so like the existing auth code these use rawDb, keyed by the token hash or the user id.
// Revoking also pulls expires_at back to now: any check on expires_at alone already rejects it.

type SessionRow = typeof schema.sessions.$inferSelect;

export function isSessionActive(row: Pick<SessionRow, "expiresAt" | "revokedAt">, now = new Date()): boolean {
  return row.revokedAt === null && row.expiresAt.getTime() > now.getTime();
}

const revokeSet = (reason: SessionRevokeReason) => ({
  revokedAt: sql`now()`,
  revokedReason: reason,
  expiresAt: sql`least(${schema.sessions.expiresAt}, now())`,
});

/** Ends one session. Returns false if it was unknown or already revoked. */
export async function revokeSession(tokenHash: string, reason: SessionRevokeReason): Promise<boolean> {
  const rows = await rawDb.update(schema.sessions).set(revokeSet(reason))
    .where(and(eq(schema.sessions.tokenHash, tokenHash), isNull(schema.sessions.revokedAt)))
    .returning({ id: schema.sessions.id });
  return rows.length > 0;
}

/** Ends every live session of a user, optionally keeping the caller's own. Returns how many ended. */
export async function revokeUserSessions(userId: string, reason: SessionRevokeReason, opts: { exceptTokenHash?: string } = {}): Promise<number> {
  const rows = await rawDb.update(schema.sessions).set(revokeSet(reason))
    .where(and(
      eq(schema.sessions.userId, userId),
      isNull(schema.sessions.revokedAt),
      opts.exceptTokenHash ? ne(schema.sessions.tokenHash, opts.exceptTokenHash) : undefined,
    ))
    .returning({ id: schema.sessions.id });
  return rows.length;
}

/** Deletes sessions that expired or were revoked more than `olderThanDays` ago. Returns how many. */
export async function pruneSessions(olderThanDays = 30): Promise<number> {
  if (!Number.isFinite(olderThanDays) || olderThanDays < 1) throw new Error("olderThanDays must be at least 1");
  const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
  const rows = await rawDb.delete(schema.sessions)
    .where(or(lt(schema.sessions.expiresAt, cutoff), lt(schema.sessions.revokedAt, cutoff)))
    .returning({ id: schema.sessions.id });
  return rows.length;
}
