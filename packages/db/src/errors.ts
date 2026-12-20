import { DrizzleQueryError } from "drizzle-orm";

// Drizzle wraps every failed query. Its message and stack contain the query's values (emails, draft
// text, names), so they must not reach logs, stored error text or users. These helpers read the
// Postgres error underneath and leave the values out, including Postgres's own `detail` line.

interface PgFields { code?: unknown; constraint?: unknown; table?: unknown }

function underlying(err: unknown): unknown {
  return err instanceof DrizzleQueryError ? err.cause ?? new Error("Database query failed.") : err;
}

/** True when a unique index refused the write (Postgres 23505). */
export function isUniqueViolation(err: unknown): boolean {
  const cause = underlying(err);
  return typeof cause === "object" && cause !== null && (cause as PgFields).code === "23505";
}

/** One line for a log or a stored reason, without query values. */
export function describeError(err: unknown): string {
  const cause = underlying(err);
  return cause instanceof Error ? cause.message : String(cause);
}

/** For the API logger's `err` serializer. */
export function errorForLog(err: unknown): { type: string; message: string; stack: string; [key: string]: unknown } {
  const cause = underlying(err);
  if (!(cause instanceof Error)) return { type: typeof cause, message: String(cause), stack: "" };
  const { code, constraint, table } = cause as PgFields;
  const frames = ((err instanceof Error && err.stack) || "").split("\n").filter((line) => /^\s+at /.test(line)).join("\n");
  return { type: cause.name, message: cause.message, ...(code ? { code } : {}), ...(constraint ? { constraint } : {}), ...(table ? { table } : {}), stack: frames };
}
