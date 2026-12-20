// WordPress connector — Skill 2's Phase 1 default (skills/seo-geo-aio-implementor.md §2).
// Auth: WordPress Application Passwords (HTTP Basic) — buildable now, no external gate.
// Applies fixes through the companion plugin (plugins/wordpress/sector-companion),
// which renders JSON-LD SERVER-SIDE in wp_head. That matters: GPTBot/ClaudeBot/
// PerplexityBot don't execute JS, so a client-side injected snippet would NOT
// reach the AI-crawler audience (skill §3). Server-rendered output does.
//
// Implements only what Slice 3 needs: verify credentials + apply JSON-LD.
// No fetch/publish/schedule — say so per the Connector contract.

export interface WordPressCredentials {
  siteUrl: string;
  username: string;
  applicationPassword: string;
}

import { fetch } from "undici";
import { guardedAgent } from "@sector/shared/net-guard";

const TIMEOUT_MS = 10_000;

function authHeader(c: WordPressCredentials): string {
  return "Basic " + Buffer.from(`${c.username}:${c.applicationPassword}`).toString("base64");
}

function endpoint(siteUrl: string, path: string): string {
  return new URL(path.replace(/^\/+/, ""), siteUrl.endsWith("/") ? siteUrl : siteUrl + "/").toString();
}

export class WordPressError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "WordPressError";
  }
}

// Redirects are never followed: that would forward the Basic-auth header to another host.
// Instead tell the user which address to connect with (typically apex -> www, http -> https).
async function requestWordPress(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) {
  // Guarded agent: the site address is user-supplied, so every connection is SSRF-checked on the IP dialled.
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "manual", dispatcher: guardedAgent() });
  const location = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && location) {
    const target = new URL(location, url);
    const siteRoot = new URL(target.pathname.replace(/wp-json\/.*$/, ""), target).toString();
    throw new WordPressError(`This site redirects to ${siteRoot} — connect using that address instead.`, res.status);
  }
  return res;
}

// WordPress with plain permalinks exposes REST routes through index.php.
async function wpFetch(url: string, init: Parameters<typeof requestWordPress>[1]) {
  const response = await requestWordPress(url, init);
  if (response.status !== 404) return response;
  const fallback = new URL(url);
  const marker = fallback.pathname.lastIndexOf("/wp-json/");
  if (marker < 0) return response;
  fallback.searchParams.set("rest_route", fallback.pathname.slice(marker + "/wp-json".length));
  fallback.pathname = fallback.pathname.slice(0, marker) + "/index.php";
  await response.body?.cancel();
  return requestWordPress(fallback.href, init);
}

// 0.3.0 is the first plugin version with the limited "SEctOr Connector" role. Older versions
// only accepted administrators, so they are refused rather than given an admin password.
export const MIN_PLUGIN_VERSION = "0.3.0";
const versionAtLeast = (v: unknown, min: string) => {
  if (typeof v !== "string") return false;
  const a = v.split(".").map(Number), b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) { const x = a[i] ?? 0, y = b[i] ?? 0; if (Number.isNaN(x)) return false; if (x !== y) return x > y; }
  return true;
};

/** Confirms the credentials are valid, that the companion plugin is installed and current, and that the user is not an administrator. */
export async function verifyWordPressCredentials(c: WordPressCredentials): Promise<{ ok: true; userName: string }> {
  const me = await wpFetch(endpoint(c.siteUrl, "/wp-json/wp/v2/users/me"), { headers: { authorization: authHeader(c) } });
  if (me.status === 401 || me.status === 403) throw new WordPressError("WordPress rejected the credentials.", me.status);
  if (!me.ok) throw new WordPressError(`WordPress returned ${me.status} for credential check.`, me.status);
  const body = (await me.json()) as { name?: string };

  const plugin = await wpFetch(endpoint(c.siteUrl, "/wp-json/sector/v1/status"), { headers: { authorization: authHeader(c) } });
  if (plugin.status === 401 || plugin.status === 403) throw new WordPressError("This WordPress user cannot use SEctOr Companion. Connect with a user that has the SEctOr Connector role, not an administrator.", plugin.status);
  if (!plugin.ok) throw new WordPressError("The SEctOr companion plugin is not installed or not active on this site.", plugin.status);
  const status = (await plugin.json().catch(() => ({}))) as { version?: unknown; admin?: unknown };
  if (!versionAtLeast(status.version, MIN_PLUGIN_VERSION)) throw new WordPressError(`Update the SEctOr Companion plugin to version ${MIN_PLUGIN_VERSION} or later, then connect again.`);
  if (status.admin === true) throw new WordPressError("This is an administrator account. Connect with a user that has only the SEctOr Connector role, so SEctOr never holds admin access to your site.");
  return { ok: true, userName: body.name ?? c.username };
}

/** Reads only the schema managed by Sector; an older plugin must be upgraded. */
export async function readJsonLdSchema(c: WordPressCredentials): Promise<Record<string, unknown> | null> {
  const res = await wpFetch(endpoint(c.siteUrl, "/wp-json/sector/v1/schema"), { headers: { authorization: authHeader(c) } });
  if (!res.ok) throw new WordPressError("Update SEctOr Companion before applying a fix: schema backup is unavailable.", res.status);
  const body = await res.json() as { jsonLd: Record<string, unknown> | null };
  if (!("jsonLd" in body)) throw new WordPressError("The plugin did not return a schema snapshot.");
  return body.jsonLd;
}

/** Compare-and-swap prevents overwriting a value changed since approval. */
export async function applyJsonLdSchema(c: WordPressCredentials, jsonLd: Record<string, unknown> | null, expectedJsonLd: Record<string, unknown> | null): Promise<void> {
  const res = await wpFetch(endpoint(c.siteUrl, "/wp-json/sector/v1/schema"), {
    method: "POST", headers: { authorization: authHeader(c), "content-type": "application/json" },
    body: JSON.stringify({ jsonLd, expectedJsonLd }),
  });
  if (!res.ok) throw new WordPressError(`Companion plugin refused the schema update (${res.status}). Recheck the website before retrying.`, res.status);
}
