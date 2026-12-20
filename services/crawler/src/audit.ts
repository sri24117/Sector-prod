import { detectPlatform } from "./platform.js";
import * as cheerio from "cheerio";
import { request, type Dispatcher } from "undici";
import { checkPublicUrl, guardedAgent, readCapped } from "@sector/shared/net-guard";

// Every request goes through the guarded agent (SSRF check on the IP actually
// dialled), carries the caller's abort signal, and reads a capped body.
const UA = "SEctOrAuditBot/0.1 (+https://sector.example/bot)";
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_TEXT_BYTES = 256 * 1024;
interface Net { dispatcher: Dispatcher; signal?: AbortSignal }

// See README.md — this is a reconstruction of the original audit-engine.js
// prototype's documented design, not a re-run of the original file.

export interface CheckResult {
  checkId:
    | "schema"
    | "robots_txt_ai_block"
    | "llms_txt"
    | "heading_hierarchy"
    | "faq_pairs"
    | "front_loaded_stat"
    | "freshness";
  weight: number;
  passed: boolean;
  detail: string;
}

export interface AuditResult {
  htmlWords?: number;
  platform?: string;
  url: string;
  score: number;
  runAt: string;
  checks: CheckResult[];
  /** How long the homepage HTML took to arrive, redirects included. Informational only:
   * it is not part of the score. A full speed test is in the full report (Lighthouse). */
  speed: { responseMs: number; slow: boolean; detail: string };
  /** Funder trust check: what a funder looks for on the homepage. Informational, not part of the score. */
  funderTrust: TrustSignal[];
}

export interface TrustSignal { id: "registration" | "financials" | "contact" | "people"; passed: boolean; detail: string }

/** Above this, a visitor on a phone is already waiting before anything can render. */
export const SLOW_RESPONSE_MS = 3_000;

export function describeSpeed(responseMs: number): AuditResult["speed"] {
  const seconds = (responseMs / 1000).toFixed(1);
  const slow = responseMs > SLOW_RESPONSE_MS;
  return {
    responseMs,
    slow,
    detail: slow
      ? `Your homepage took ${seconds} seconds just to arrive, before any images or scripts. Many visitors leave after about 3 seconds. The full report includes a complete speed test.`
      : `Your homepage arrived in ${seconds} seconds. The full report includes a complete speed test.`,
  };
}

const AI_CRAWLER_UA_TOKENS = [
  "GPTBot",
  "ClaudeBot",
  "PerplexityBot",
  "Google-Extended",
  "CCBot",
];

async function fetchText(url: string, net: Net): Promise<string> {
  const res = await request(url, { headers: { "user-agent": UA }, dispatcher: net.dispatcher, signal: net.signal });
  if (res.statusCode >= 300) { await res.body.dump(); throw new Error(`HTTP ${res.statusCode}`); }
  return (await readCapped(res.body, MAX_TEXT_BYTES)).text;
}

function checkSchema($: cheerio.CheerioAPI): CheckResult {
  const scripts = $('script[type="application/ld+json"]');
  let hasOrgOrArticleOrFaq = false;
  scripts.each((_, el) => {
    try {
      const json = JSON.parse($(el).text());
      const documents: Record<string, unknown>[] = [];
      const walk = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === "object") { const doc = value as Record<string, unknown>; documents.push(doc); if (doc["@graph"]) walk(doc["@graph"]); }
      };
      walk(json);
      const types = documents.map((doc) => doc["@type"]);
      const flat = types.flat().filter(Boolean).map(String);
      if (
        flat.some((t) =>
          ["Organization", "NGO", "Article", "BlogPosting", "FAQPage"].includes(t),
        )
      ) {
        hasOrgOrArticleOrFaq = true;
      }
    } catch {
      // malformed JSON-LD counts as not present, not a crash
    }
  });
  return {
    checkId: "schema",
    weight: 20,
    passed: hasOrgOrArticleOrFaq,
    detail: hasOrgOrArticleOrFaq
      ? "JSON-LD schema found (Organization/NGO/Article/FAQPage)"
      : "No relevant JSON-LD schema found",
  };
}


/** Whether the most specific robots group disallows the homepage. It does not
 * describe training rights, all subpaths, or search rankings. */
export function robotsBlocksRoot(text: string, token: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let group = { agents: [] as string[], rules: [] as { allow: boolean; path: string }[] };
  let rulesStarted = false;
  for (const line of text.split(/\r?\n/)) {
    const clean = line.split("#")[0]!.trim();
    const match = /^([\w-]+)\s*:\s*(.*)$/.exec(clean);
    if (!match) continue;
    const key = match[1]!.toLowerCase(), value = match[2]!.trim();
    if (key === "user-agent") {
      if (rulesStarted) { groups.push(group); group = { agents: [], rules: [] }; rulesStarted = false; }
      group.agents.push(value.toLowerCase());
    } else if ((key === "allow" || key === "disallow") && group.agents.length) {
      rulesStarted = true;
      if (value) group.rules.push({ allow: key === "allow", path: value });
    }
  }
  groups.push(group);
  const specificity = (agent: string) => agent === "*" ? 0 : token.toLowerCase().includes(agent) ? agent.length : -1;
  const best = Math.max(-1, ...groups.flatMap((g) => g.agents.map(specificity)));
  if (best < 0) return false;
  const matching = groups.filter((g) => g.agents.some((a) => specificity(a) === best));
  const rules = matching.flatMap((g) => g.rules).filter((r) => {
    const anchored = r.path.endsWith("$");
    const pattern = (anchored ? r.path.slice(0, -1) : r.path).split("*").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp("^" + pattern + (anchored ? "$" : "")).test("/");
  });
  rules.sort((a, b) => b.path.replace(/[*$]/g, "").length - a.path.replace(/[*$]/g, "").length || Number(b.allow) - Number(a.allow));
  return rules[0]?.allow === false;
}

async function checkRobotsTxt(baseUrl: string, net: Net): Promise<CheckResult> {
  try {
    const robotsUrl = new URL("/robots.txt", baseUrl).toString();
    const text = await fetchText(robotsUrl, net);
    const blocked = AI_CRAWLER_UA_TOKENS.filter((token) => robotsBlocksRoot(text, token));
    return {
      checkId: "robots_txt_ai_block",
      weight: 15,
      passed: blocked.length === 0,
      detail:
        blocked.length === 0
          ? "No AI crawlers blocked in robots.txt"
          : `Blocks: ${blocked.join(", ")}`,
    };
  } catch (error) {
    const absent = error instanceof Error && /HTTP (404|410)$/.test(error.message);
    // A missing resource is different from a server/network failure.
    return {
      checkId: "robots_txt_ai_block",
      weight: 15,
      passed: absent,
      detail: absent ? "No robots.txt found (no declared restrictions)" : "Could not read robots.txt; crawler access is unknown.",
    };
  }
}

async function checkLlmsTxt(baseUrl: string, net: Net): Promise<CheckResult> {
  // Kept low-weight deliberately — see skills/audit-engine.md: 97% of
  // published llms.txt files receive zero AI-system requests. This is
  // hygiene, not a growth lever. Do not raise this weight.
  try {
    const llmsUrl = new URL("/llms.txt", baseUrl).toString();
    const res = await request(llmsUrl, { headers: { "user-agent": UA }, dispatcher: net.dispatcher, signal: net.signal });
    const { text } = await readCapped(res.body, MAX_TEXT_BYTES);
    const contentType = String(res.headers["content-type"] ?? "");
    const passed = res.statusCode === 200 && !/html/i.test(contentType) && !/<(?:!doctype|html|body)\b/i.test(text) && /^#\s+\S/m.test(text);
    return {
      checkId: "llms_txt",
      weight: 5,
      passed,
      detail: passed ? "llms.txt present" : "llms.txt not found",
    };
  } catch {
    return { checkId: "llms_txt", weight: 5, passed: false, detail: "llms.txt not found" };
  }
}

function checkHeadingHierarchy($: cheerio.CheerioAPI): CheckResult {
  const h1Count = $("h1").length;
  const h2Count = $("h2").length;
  // Catches the WordPress/Elementor bug where the page title renders as an
  // H2 (or lower) instead of a true H1, and pages with zero or multiple H1s.
  const passed = h1Count === 1 && h2Count > 0;
  return {
    checkId: "heading_hierarchy",
    weight: 15,
    passed,
    detail: `Found ${h1Count} <h1>, ${h2Count} <h2>`,
  };
}

function checkFaqPairs($: cheerio.CheerioAPI): CheckResult {
  // Schema-first: look for FAQPage mainEntity count.
  let faqCount = 0;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const json = JSON.parse($(el).text());
      const entities = Array.isArray(json) ? json : [json];
      for (const entity of entities) {
        if (entity["@type"] === "FAQPage" && Array.isArray(entity.mainEntity)) {
          faqCount = Math.max(faqCount, entity.mainEntity.length);
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  });

  // Heuristic fallback: headings ending in "?" followed by a paragraph.
  if (faqCount === 0) {
    $("h2, h3, h4").each((_, el) => {
      const text = $(el).text().trim();
      if (text.endsWith("?")) faqCount += 1;
    });
  }

  const passed = faqCount >= 3 && faqCount <= 6;
  return {
    checkId: "faq_pairs",
    weight: 20,
    passed,
    detail: `Found ${faqCount} FAQ-style Q&A pairs (target: 3-6)`,
  };
}

// Text a visitor actually reads: no code, styles, icons or menus. cheerio's .text() on <body>
// includes <script>/<style> contents, which made any CSS colour or tracking ID count as a "stat".
export function visibleText($: cheerio.CheerioAPI): string {
  const body = $("body").clone();
  body.find("script, style, noscript, template, svg, iframe, nav, footer, [role=navigation], [aria-hidden=true]").remove();
  return body.text().replace(/\s+/g, " ").trim();
}

// A figure with impact context: a percentage, an Indian or Western scale word, "500+", a
// comma-grouped number, or a number followed by who/what it counts. Bare years, phone numbers
// and icon names do not match.
const SCALE = "lakhs?|crores?|million|billion|thousand|k\\b";
const COUNTED = "children|child|girls?|boys?|women|men|youth|students?|families|households|people|persons|lives|villages?|schools?|districts?|states|communities|beneficiaries|volunteers|farmers|patients|meals|trees|years|partners|projects|programmes|programs|centres|centers";
const STAT_RE = new RegExp(
  `(?<![\\d+])(?:` +
    `\\d+(?:\\.\\d+)?\\s?%` + // 87%
    `|\\d[\\d,.]*\\s*(?:${SCALE})` + // 20 lakh, 10 million, 2.5 crore
    `|\\d[\\d,]*\\+` + // 500+
    `|\\d{1,3}(?:,\\d{2,3})+(?!\\d)` + // 10,000 or 1,00,000
    `|\\d+(?:\\.\\d+)?\\s+(?:${COUNTED})\\b` + // 300 villages
  `)`,
  "i",
);

/** The first impact figure in the given text, or null. Exported for tests. */
export function findImpactStat(text: string): string | null {
  return STAT_RE.exec(text)?.[0].trim() ?? null;
}

function checkFrontLoadedStat($: cheerio.CheerioAPI): CheckResult {
  const text = visibleText($);
  const stat = findImpactStat(text.slice(0, Math.floor(text.length * 0.3)));
  return {
    checkId: "front_loaded_stat",
    weight: 15,
    passed: stat !== null,
    detail: stat
      ? `A concrete impact figure ("${stat}") appears in the first 30% of visible content`
      : "No concrete impact figure found in the first 30% of visible content",
  };
}

// Some servers stamp every response with Last-Modified = now, which says nothing about the
// content. A header this close to the response time is treated as generated, not a real date.
const GENERATED_LAST_MODIFIED_MS = 5 * 60_000;

export function meaningfulLastModified(lastModified?: string, responseDate?: string): boolean {
  if (!lastModified) return false;
  const modified = Date.parse(lastModified);
  if (Number.isNaN(modified)) return false;
  const served = responseDate && !Number.isNaN(Date.parse(responseDate)) ? Date.parse(responseDate) : Date.now();
  return served - modified > GENERATED_LAST_MODIFIED_MS;
}

function schemaDate($: cheerio.CheerioAPI): string | null {
  let found: string | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const walk = (v: unknown): void => {
        if (found) return;
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          const d = o["dateModified"] ?? o["datePublished"];
          if (typeof d === "string" && !Number.isNaN(Date.parse(d))) { found = d; return; }
          if (o["@graph"]) walk(o["@graph"]);
        }
      };
      walk(JSON.parse($(el).text()));
    } catch {
      // malformed JSON-LD is ignored here; the schema check reports it
    }
  });
  return found;
}

function checkFreshness($: cheerio.CheerioAPI, lastModifiedHeader?: string, responseDate?: string): CheckResult {
  const hasTimeTag = $("time").length > 0;
  const hasVisibleUpdated = /\b(last\s+updated|last\s+reviewed|updated\s+on)\b/i.test(visibleText($));
  const metaModified = $('meta[property="article:modified_time"]').attr("content")?.trim() || "";
  const ldDate = schemaDate($);
  const header = meaningfulLastModified(lastModifiedHeader, responseDate);
  const passed = hasTimeTag || hasVisibleUpdated || Boolean(metaModified) || Boolean(ldDate) || header;
  return {
    checkId: "freshness",
    weight: 10,
    passed,
    detail: hasTimeTag
      ? "<time> tag present"
      : hasVisibleUpdated
        ? "Visible 'last updated' text found"
        : ldDate
          ? `Structured data date: ${ldDate}`
          : metaModified
            ? `Page modified date: ${metaModified}`
            : header
              ? `Last-Modified header: ${lastModifiedHeader}`
              : lastModifiedHeader
                ? "No freshness signal found (the server's Last-Modified date is just the time of the request)"
                : "No freshness signal found",
  };
}

// ---- Funder trust check ----
// Deterministic signals a CSR team or donor checks before trusting an NGO's website. Found from
// the homepage only, so a "not found" means "not visible from the homepage", never "missing".
const REGISTRATION_RE = /\b(?:12\s?AA?\b|80\s?G\b|CSR[-\s]?1\b|FCRA\b|NGO\s?Darpan|Darpan\s?ID|registered\s+(?:under|as|with)\b|registration\s+(?:no|number)\b|section\s?8\s+compan)/i;
const FINANCIALS_RE = /annual[-\s]?report|audited|financial[-\s]?statement|financials|balance[-\s]?sheet|accounts?\s+\d{4}/i;
const PEOPLE_RE = /about[-\s]?us|our[-\s]?team|\bteam\b|board|trustees?|governance|leadership|founders?/i;

export function funderTrustSignals($: cheerio.CheerioAPI): TrustSignal[] {
  const text = $("body").text().replace(/\s+/g, " ");
  const links = $("a[href]").toArray().map((el) => `${$(el).text()} ${$(el).attr("href") ?? ""}`);
  const registration = REGISTRATION_RE.exec(text)?.[0];
  const financials = links.find((l) => FINANCIALS_RE.test(l));
  const contact = $('a[href^="mailto:"], a[href^="tel:"]').length > 0 || links.some((l) => /contact/i.test(l));
  const people = links.find((l) => PEOPLE_RE.test(l));
  return [
    { id: "registration", passed: !!registration, detail: registration ? `Registration details are mentioned ("${registration.trim()}").` : "No registration details (such as 12A, 80G, CSR-1 or FCRA) are visible from the homepage." },
    { id: "financials", passed: !!financials, detail: financials ? "There is a link to an annual report or financial statements." : "No link to an annual report or audited financial statements on the homepage." },
    { id: "contact", passed: contact, detail: contact ? "There is a way to contact you from the homepage." : "No email, phone or contact page link on the homepage." },
    { id: "people", passed: !!people, detail: people ? "There is a link to who runs the organization (about, team or board)." : "No link to your team, board or trustees on the homepage." },
  ];
}

export interface RunAuditOptions {
  research?: boolean;
  // Pre-check before every page request, including each redirect hop. Defaults
  // to checkPublicUrl; the guarded agent re-checks the real IP at connect time.
  allowUrl?: (url: string) => Promise<boolean>;
  // Abort the whole audit (all its requests), e.g. AbortSignal.timeout(10_000).
  signal?: AbortSignal;
  // Tests may inject an agent; production always uses the guarded one.
  dispatcher?: Dispatcher;
}

const MAX_REDIRECTS = 5;

export async function runAudit(startUrl: string, opts: RunAuditOptions = {}): Promise<AuditResult> {
  const net: Net = { dispatcher: opts.dispatcher ?? guardedAgent(), signal: opts.signal };
  const allowUrl = opts.allowUrl ?? (async (u: string) => checkPublicUrl(u));
  let url = startUrl;
  let res;
  const started = performance.now();
  for (let hop = 0; ; hop++) {
    if (!(await allowUrl(url))) throw new Error(`URL not allowed: ${url}`);
    res = await request(url, { headers: { "user-agent": UA }, dispatcher: net.dispatcher, signal: net.signal });
    const location = res.headers.location;
    if (res.statusCode < 300 || res.statusCode >= 400 || typeof location !== "string") break;
    await res.body.dump();
    if (hop >= MAX_REDIRECTS) throw new Error(`Too many redirects from ${startUrl}`);
    url = new URL(location, url).toString();
  }
  if (res.statusCode < 200 || res.statusCode >= 300) {
    await res.body.dump();
    throw new Error(`Homepage returned HTTP ${res.statusCode}; no assessment was produced.`);
  }
  const { text: html } = await readCapped(res.body, MAX_HTML_BYTES);
  const speed = describeSpeed(Math.round(performance.now() - started));
  const $ = cheerio.load(html);
  const lastModified = res.headers["last-modified"] as string | undefined;
  const responseDate = res.headers["date"] as string | undefined;

  const robots = await checkRobotsTxt(url, net);
  const llms = await checkLlmsTxt(url, net);
  net.signal?.throwIfAborted(); // a timed-out audit stops here instead of reporting partial results
  const checks: CheckResult[] = [
    checkSchema($),
    robots,
    llms,
    checkHeadingHierarchy($),
    checkFaqPairs($),
    checkFrontLoadedStat($),
    checkFreshness($, lastModified, responseDate),
  ];

  const score = checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0);

  let research;
  if (opts.research) {
    const platform = detectPlatform(html, res.headers);
    $("script, style, noscript").remove();
    research = { platform, htmlWords: $("body").text().split(/\s+/).filter(Boolean).length };
  }
  return { ...research, url, score, runAt: new Date().toISOString(), checks, speed, funderTrust: funderTrustSignals($) };
}
