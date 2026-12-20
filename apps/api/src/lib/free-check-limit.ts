// Free Visibility Check rate limit per website (pricing handoff section 3: "per IP address and per
// domain"). The per-IP limit is the route's @fastify/rate-limit config. This one stops many IPs
// from re-checking the same site to run up crawl and AI costs. In memory: SEctOr runs one API
// process (ADR-0003), so one counter is the whole picture; a restart only resets it early.

export const DOMAIN_CHECKS_PER_HOUR = 5;
const WINDOW_MS = 60 * 60_000;
const recent = new Map<string, number[]>();

export function checkDomain(url: string): string {
  return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
}

/** Records one check for the domain and returns false when it is over the hourly limit. */
export function admitDomainCheck(url: string, now = Date.now()): boolean {
  const domain = checkDomain(url);
  const kept = (recent.get(domain) ?? []).filter((at) => now - at < WINDOW_MS);
  if (kept.length >= DOMAIN_CHECKS_PER_HOUR) { recent.set(domain, kept); return false; }
  kept.push(now);
  recent.set(domain, kept);
  if (recent.size > 10_000) for (const [key, times] of recent) if (!times.some((at) => now - at < WINDOW_MS)) recent.delete(key);
  return true;
}

export function resetDomainChecks(): void { recent.clear(); }
