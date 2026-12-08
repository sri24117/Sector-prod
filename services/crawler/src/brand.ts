import * as cheerio from "cheerio";
import { request } from "undici";
import { checkPublicUrl, guardedAgent, readCapped } from "@sector/shared/net-guard";

export interface BrandSnapshot {
  url: string; capturedAt: string; title: string; description: string; heading: string;
  headings: string[]; opening: string; wordCount: number;
  signals: { id: string; label: string; passed: boolean; evidence: string }[];
}

export function extractBrandSnapshot(html: string, url: string): BrandSnapshot {
  const $ = cheerio.load(html);
  $("script:not([type='application/ld+json']), style, noscript, nav, footer").remove();
  const clean = (text: string, length = 240) => text.replace(/\s+/g, " ").trim().slice(0, length);
  const title = clean($("title").first().text()), description = clean($('meta[name="description"]').attr("content") ?? "");
  const heading = clean($("h1").first().text()), headings = $("h2").toArray().slice(0, 8).map((el) => clean($(el).text(), 120));
  // Preserve word boundaries between adjacent block elements in minified HTML.
  $("h1,h2,h3,h4,p,li,section,article,div,br").after("\n");
  const main = ($("main").length ? $("main") : $("body")).clone();
  main.find("script, [hidden], [aria-hidden='true']").remove();
  const text = clean(main.text(), 200_000), opening = text.slice(0, 350);
  const cta = $("a,button").toArray().map((el) => clean($(el).text(), 100)).find((label) => /\b(donate|volunteer|support us|join us|get involved|give now)\b/i.test(label));
  const impact = text.slice(0, 2500).match(/\b\d[\d,.]*\s*(?:%|(?:children|students|people|families|schools|communities|volunteers|beneficiaries)\b)/i)?.[0];
  let schema = false;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const visit = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === "object") { const row = value as Record<string, unknown>; if ([row["@type"]].flat().some((type) => type === "NGO" || type === "Organization")) schema = true; if (row["@graph"]) visit(row["@graph"]); }
      };
      visit(JSON.parse($(el).text()));
    } catch { /* Malformed schema is not evidence of a valid organization schema. */ }
  });
  return { url, capturedAt: new Date().toISOString(), title, description, heading, headings, opening, wordCount: text.split(/\s+/).filter(Boolean).length,
    signals: [
      { id: "title", label: "Descriptive page title", passed: title.length >= 10, evidence: title || "No title found" },
      { id: "description", label: "Search description", passed: description.length >= 40, evidence: description || "No meta description found" },
      { id: "headings", label: "Clear heading structure", passed: $("h1").length === 1 && headings.length > 0, evidence: `${$("h1").length} H1; ${$("h2").length} H2. ${heading}` },
      { id: "action", label: "Visible involvement action", passed: !!cta, evidence: cta || "No donate, volunteer or involvement action found in delivered HTML" },
      { id: "impact", label: "Concrete impact near the top", passed: !!impact, evidence: impact || "No numeric impact statement found in the first 2,500 text characters" },
      { id: "schema", label: "Organization structured data", passed: schema, evidence: schema ? "Organization or NGO type in valid JSON-LD" : "No Organization or NGO type found in valid JSON-LD" },
    ] };
}

export async function inspectBrandSite(start: string, signal: AbortSignal): Promise<BrandSnapshot> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    if (!checkPublicUrl(url)) throw new Error("Address is not a public website.");
    const response = await request(url, { dispatcher: guardedAgent(), signal, maxRedirections: 0, headers: { "user-agent": "SEctOrAuditBot/0.1" } });
    if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
      await response.body.dump(); url = new URL(String(response.headers.location), url).toString(); continue;
    }
    if (response.statusCode !== 200 || !String(response.headers["content-type"] ?? "").includes("text/html")) { await response.body.dump(); throw new Error("Website did not return an HTML page."); }
    const body = await readCapped(response.body, 1024 * 1024);
    if (body.truncated) throw new Error("The page was too large to compare reliably.");
    return extractBrandSnapshot(body.text, url);
  }
  throw new Error("The page redirected too many times.");
}
