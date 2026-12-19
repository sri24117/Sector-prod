// Per-account brake on password guessing (security review 2026-10, finding M4). The route's
// per-IP limit does not stop a guesser spreading attempts across many addresses. This counts
// failed logins per email for an hour. It applies to unknown emails exactly as to real ones,
// so the answer never reveals whether an account exists. One API process runs per
// deployment, so in-memory state is enough; a restart only forgives recent failures.

const WINDOW_MS = 60 * 60_000;
export const MAX_FAILED_LOGINS_PER_ACCOUNT = 20;
const MAX_TRACKED = 50_000;

const failures = new Map<string, { count: number; resetAt: number }>();

function entry(email: string, now: number) {
  const e = failures.get(email);
  if (e && e.resetAt > now) return e;
  if (e) failures.delete(email);
  return undefined;
}

export function loginBlocked(email: string, now = Date.now()): boolean {
  return (entry(email, now)?.count ?? 0) >= MAX_FAILED_LOGINS_PER_ACCOUNT;
}

export function recordFailedLogin(email: string, now = Date.now()): void {
  const e = entry(email, now);
  if (e) { e.count += 1; return; }
  if (failures.size >= MAX_TRACKED) {
    for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k);
    if (failures.size >= MAX_TRACKED) failures.delete(failures.keys().next().value!);
  }
  failures.set(email, { count: 1, resetAt: now + WINDOW_MS });
}

export function clearFailedLogins(email: string): void { failures.delete(email); }
export function resetLoginLimitForTests(): void { failures.clear(); }
