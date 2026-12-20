import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Action, ReportData } from "./types.js";
import { bucketOf, homeLighthouse, overallScore, plainAxe } from "./analysis.js";
import { SCORE_MODEL } from "./types.js";
import { DEFAULT_BRAND, type Brand } from "./brand.js";
import { detectPlatform, type SitePlatform } from "./platform.js";
import { fixStepsFor, platformLabel } from "./fix-steps.js";

// The full report as one self-contained HTML document (no scripts, embedded fonts and
// screenshots). The same HTML is shown online and printed to PDF.
//
// Written for a non-technical reader: the first page says what the score means and what to
// do first; each area then lists what to fix (who, how long, where) and what already works;
// a printable to-do list follows; technical tables for the web person come last.

export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

let fontCss: string | undefined;
function fonts(): string {
  if (fontCss !== undefined) return fontCss;
  try {
    const f = (n: string) => readFileSync(fileURLToPath(new URL(`../../assets/${n}`, import.meta.url))).toString("base64");
    fontCss = `@font-face{font-family:Newsreader;src:url(data:font/woff2;base64,${f("newsreader-latin-var.woff2")}) format("woff2");font-weight:400 500}
@font-face{font-family:"Public Sans";src:url(data:font/woff2;base64,${f("public-sans-latin-var.woff2")}) format("woff2");font-weight:400 600}`;
  } catch { fontCss = ""; }
  return fontCss;
}

type Section = Action["section"];
const SERIOUS: Record<string, string> = { critical: "Blocks some people", serious: "Hard for some people", moderate: "Annoying", minor: "Minor" };
const AREA = { performance: "Speed on phones", seo: "Search basics", accessibility: "Easy for everyone to use", bestPractices: "Safe and up to date" } as const;
const SECTIONS: { name: Section; id: string; intro: string }[] = [
  { name: "Search", id: "search", intro: "How easily Google and AI assistants can find your pages, understand them and show them to people." },
  { name: "Website health", id: "health", intro: "How fast your website opens on a phone, whether it is secure, and whether its links work." },
  { name: "Accessibility", id: "access", intro: "Whether people with low vision, or who use a keyboard or screen reader, can use your homepage." },
  { name: "Social and sharing", id: "social", intro: "The social profiles your website points to, and how your link looks when someone shares it." },
];
const OWNER: Record<Action["owner"], string> = { "You": "You", "Your web person": "Your web person", "SEctOr (WordPress)": "SEctOr can do this on WordPress" };

const tone = (n: number) => (n >= 90 ? "good" : "warn");
const headline = (n: number) =>
  n >= 90 ? "Your website is in good shape." :
  n >= 70 ? "Your website is in fair shape, with a few things to fix." :
  n >= 50 ? "Your website works, but several things are holding it back." :
  "Your website needs attention in several places.";
const path = (u: string) => { try { const x = new URL(u); const p = x.pathname + x.search; return p === "/" ? "Homepage" : p; } catch { return u; } };
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

const MARK_OK = `<svg class="mk ok" viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 10.4l3 3L14.6 7"/></svg>`;
const MARK_NO = `<svg class="mk no" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 7l6 6M13 7l-6 6"/></svg>`;
const MARK_NA = `<svg class="mk na" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 10h8"/></svg>`;
/** A section whose main test could not run: having no findings there does not mean it is fine. */
const unchecked = (d: ReportData, s: Section) => (s === "Website health" && !homeLighthouse(d)) || (s === "Accessibility" && d.axe === null);
const yes = (ok: boolean) => (ok ? `<span class="yn">${MARK_OK}Yes</span>` : `<span class="yn">${MARK_NO}No</span>`);
const meter = (n: number) => `<span class="meter ${tone(n)}" aria-hidden="true"><span style="width:${Math.max(2, Math.min(100, n))}%"></span></span>`;

function whereLine(a: Action): string {
  if (!a.where.length) return "";
  const shown = a.where.slice(0, 5).map((w) => esc(path(w.split(" (found on")[0]!)));
  return `<p class="where"><span>Where</span> ${shown.join(", ")}${a.where.length > 5 ? ` and ${a.where.length - 5} more` : ""}</p>`;
}

function fixCard(a: Action, n: number, platform: SitePlatform): string {
  const b = bucketOf(a);
  return `<article class="fix"><div class="fix-head"><h4>${esc(a.title)}</h4><span class="prio prio-${b === "Do first" ? "high" : b === "This month" ? "mid" : "low"}">${b}</span></div>
<p class="why">${esc(a.why)}</p>
<p class="meta"><span>${esc(a.effort)}</span><span>Who: ${esc(OWNER[a.owner])}</span></p>${whereLine(a)}
<p class="how-link"><a href="#how-${n}">Step by step${platform === "unknown" ? "" : ` on ${esc(platformLabel(platform))}`}</a></p></article>`;
}

/** Things that were checked and are already fine, per section. Only measured facts. */
function working(d: ReportData, s: Section): string[] {
  const out: string[] = [];
  const live = d.pages.filter((p) => p.status < 400);
  const home = d.pages[0];
  const lh = homeLighthouse(d);
  if (s === "Search" && live.length) {
    const n = live.length;
    if (live.every((p) => p.title.trim())) out.push(n === 1 ? "Your page has a title." : `All ${n} pages have a title.`);
    const titles = live.map((p) => p.title.trim()).filter(Boolean);
    if (titles.length === n && new Set(titles).size === n && n > 1) out.push("Every page title is different.");
    if (live.every((p) => p.metaDescription.trim())) out.push(`${n === 1 ? "Your" : "Every"} page has a one-line description for search results.`);
    if (live.every((p) => p.h1 === 1)) out.push(`${n === 1 ? "Your" : "Every"} page has one main heading.`);
    if (home?.jsonLdTypes.length) out.push(`Your homepage describes your organization to search engines (${esc(home.jsonLdTypes.join(", "))}).`);
    if (live.every((p) => p.lang)) out.push("Your pages say which language they are in.");
  }
  if (s === "Website health") {
    if (d.siteUrl.startsWith("https://")) out.push("Your website uses a secure (https) address.");
    if (d.pages.length && d.pages.every((p) => p.hasViewport)) out.push("Your pages fit phone screens.");
    if (!d.brokenLinks.length) out.push("No broken links on the pages we checked.");
    if (lh && lh.scores.performance >= 90) out.push("Your homepage loads quickly on phones.");
  }
  if (s === "Accessibility") {
    const imgs = d.pages.reduce((n, p) => n + p.images, 0);
    if (imgs > 0 && d.pages.every((p) => p.imagesMissingAlt === 0)) out.push(imgs === 1 ? "Your image has a description." : `All ${imgs} images have a description.`);
    if (lh && lh.scores.accessibility >= 90) out.push("Most people, including those using screen readers, can use your homepage.");
  }
  if (s === "Social and sharing") {
    const ok = d.social.filter((x) => x.state === "ok");
    if (ok.length) out.push(`Your links to ${ok.map((x) => esc(x.platform)).join(", ")} work.`);
    if (home?.og.title && home.og.image) out.push("Your homepage has a share preview with a title and picture.");
  }
  return out;
}

function sectionBody(d: ReportData, s: Section, actions: Action[]): string {
  const lh = homeLighthouse(d);
  const home = d.pages[0];
  if (s === "Website health") {
    const lcp = lh?.metrics.lcpMs;
    const rows = lh ? [
      ["Your homepage appears on a phone after", lcp !== undefined ? `${(lcp / 1000).toFixed(1)} seconds` : "Not measured", "Aim for under 2.5 seconds", lcp !== undefined && lcp <= 2500],
      ["The page jumps around while loading", lh.metrics.cls !== undefined ? String(lh.metrics.cls) : "Not measured", "Aim for under 0.1", lh.metrics.cls !== undefined && lh.metrics.cls <= 0.1],
      ["The page is too busy to respond for", lh.metrics.tbtMs !== undefined ? `${Math.round(lh.metrics.tbtMs)} ms` : "Not measured", "Aim for under 200 ms", lh.metrics.tbtMs !== undefined && lh.metrics.tbtMs <= 200],
    ] as const : [];
    return `${rows.length ? `<div class="measures">${rows.map(([label, value, aim, ok]) => `<div class="measure">${ok ? MARK_OK : MARK_NO}<div><p class="m-label">${label}</p><p class="m-aim">${aim}</p></div><p class="m-value">${esc(value)}</p></div>`).join("")}</div>` : `<p class="line">${MARK_NA}We could not measure how fast your homepage loads this time, so speed is not part of this section.</p>`}${lh?.animationsOff ? `<p class="note">Your homepage fades its content in, which hid it from the first speed test. These numbers were measured with animations turned off, so visitors may wait a little longer.</p>` : ""}
${d.screenshots.desktop || d.screenshots.mobile ? `<div class="shots">${d.screenshots.desktop ? `<figure><img alt="Your homepage on a computer" src="data:image/jpeg;base64,${d.screenshots.desktop}"><figcaption>On a computer</figcaption></figure>` : ""}${d.screenshots.mobile ? `<figure><img alt="Your homepage on a phone" src="data:image/jpeg;base64,${d.screenshots.mobile}"><figcaption>On a phone</figcaption></figure>` : ""}</div>` : ""}
<h3>Broken links</h3>${d.brokenLinks.length ? `<ul class="list">${d.brokenLinks.map((b) => `<li>${MARK_NO}<span><strong>${esc(path(b.url))}</strong> <span class="muted">gives error ${b.status}. It is linked from ${esc(path(b.foundOn))}.</span></span></li>`).join("")}</ul>` : `<p class="line">${MARK_OK}None found on the pages we checked.</p>`}
${d.unreachable.length ? `<p class="note">These pages did not load in time while we checked, so we could not tell whether they work. Open them yourself to be sure: ${d.unreachable.slice(0, 10).map((u) => esc(path(u.url))).join(", ")}.</p>` : ""}`;
  }
  if (s === "Accessibility") {
    const imgs = d.pages.reduce((n, p) => n + p.images, 0);
    const missing = d.pages.reduce((n, p) => n + p.imagesMissingAlt, 0);
    return `${d.axe === null ? `<p class="line">${MARK_NO}The automated accessibility scan could not run on your homepage this time, so we cannot say whether it has problems. Creating a new report usually fixes this.</p>`
      : d.axe.length ? (() => { const fixes = new Set(actions.map((a) => a.title)); const rest = d.axe.filter((v) => !fixes.has(plainAxe(v.id, v.help))).slice(0, 12); return rest.length ? `<p class="m-label">Smaller issues we also found on your homepage</p><table><thead><tr><th>What we found</th><th>How much it matters</th><th class="num">Places</th></tr></thead><tbody>${rest.map((v) => `<tr><td>${esc(plainAxe(v.id, v.help))}</td><td>${esc(SERIOUS[v.impact ?? "minor"] ?? "Minor")}</td><td class="num">${v.nodes}</td></tr>`).join("")}</tbody></table>` : ""; })()
      : `<p class="line">${MARK_OK}No accessibility problems found automatically on the homepage.</p>`}
${imgs ? `<p class="note">Images without a description across the pages we checked: ${missing} of ${imgs}.</p>` : ""}
<p class="note">Automated checks find many common problems, not all of them. This section is not a full accessibility (WCAG) audit, which needs a person testing the site.</p>`;
  }
  if (s === "Social and sharing") {
    return `${d.social.length ? `<table><thead><tr><th>Platform</th><th>Profile your website links to</th><th>Link works</th></tr></thead><tbody>${d.social.map((x) => `<tr><td>${esc(x.platform)}</td><td class="url">${esc(x.url)}</td><td>${x.state === "ok" ? yes(true) : x.state === "broken" ? yes(false) : `<span class="muted">Could not check automatically</span>`}</td></tr>`).join("")}</tbody></table>` : `<p class="line">${MARK_NO}Your website does not link to any social profiles.</p>`}
<h3>When someone shares your homepage</h3><table><tbody>
<tr><th>Title shown</th><td>${home?.og.title ? esc(home.og.title) : yes(false)}</td></tr>
<tr><th>Description shown</th><td>${home?.og.description ? esc(home.og.description) : yes(false)}</td></tr>
<tr><th>Picture shown</th><td>${yes(!!home?.og.image)}</td></tr>
<tr><th>Large picture on X</th><td>${yes(home?.twitterCard === "summary_large_image")}</td></tr></tbody></table>
<p class="note">Follower counts and engagement need each platform's permission and are not part of this report.</p>`;
  }
  // Search
  const live = d.pages.filter((p) => p.status < 400);
  const noDesc = live.filter((p) => !p.metaDescription.trim()).length;
  const noTitle = live.filter((p) => !p.title.trim()).length;
  const badH1 = live.filter((p) => p.h1 !== 1).length;
  const facts = live.length ? [
    [live.length - noTitle, "have a title"], [live.length - noDesc, "have a search description"], [live.length - badH1, "have one main heading"],
  ] as const : [];
  return `${facts.length ? `<div class="tally">${facts.map(([n, label]) => `<div><p class="t-num">${n}<span> of ${live.length}</span></p><p class="t-label">pages ${label}</p>${meter(Math.round((n / live.length) * 100))}</div>`).join("")}</div>` : ""}
<p class="note">Structured data on your homepage: ${home?.jsonLdTypes.length ? esc(home.jsonLdTypes.join(", ")) : "none found"}. The full page-by-page list is at the end of this report.</p>`;
}

/** The brand mark at the top of each report: the logo if one is configured, otherwise the name. */
export function brandMark(brand: Brand, label: string): string {
  return brand.logoDataUri
    ? `<p class="brand"><img class="brand-logo" src="${esc(brand.logoDataUri)}" alt="${esc(brand.name)}"><span>${esc(label)}</span></p>`
    : `<p class="brand"><i aria-hidden="true"></i>${esc(brand.name)} ${esc(label)}</p>`;
}

function howSection(d: ReportData, actions: Action[], platform: SitePlatform): string {
  if (!actions.length) return "";
  const ctx = { organizationName: d.organizationName, siteUrl: d.siteUrl, socialUrls: d.social.filter((x) => x.state !== "broken").map((x) => x.url) };
  const where = platform === "unknown" ? "" : ` on ${esc(platformLabel(platform))}`;
  const intro = platform === "wordpress"
    ? "Your website looks like WordPress, so SEctOr can make some fixes for you with one click. Here are the manual steps for every fix as well."
    : platform === "custom" ? "Your website looks custom-built, so these steps are for your web person, with the exact code to paste."
    : platform === "unknown" ? "Step-by-step instructions for each fix."
    : `Your website looks like it is built with ${esc(platformLabel(platform))}. Menus can move between plans and updates, so if a menu named here is missing, search the builder's help for the same words.`;
  return `<section class="how"><div class="sec-head"><h2>How to make each fix${where}</h2><p class="lead">${intro}</p></div>
${actions.map((a, i) => { const f = fixStepsFor(a, platform, ctx); return `<article class="how-item" id="how-${i}"><h3>${esc(a.title)}</h3><ol class="how-steps">${f.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>${f.snippet ? `<p class="m-label">${esc(f.snippet.label)}</p><pre class="code"><code>${esc(f.snippet.code)}</code></pre>` : ""}</article>`; }).join("\n")}</section>`;
}

export function renderReportHtml(d: ReportData, actions: Action[], opts: { brand?: Brand; platform?: SitePlatform } = {}): string {
  const brand = opts.brand ?? DEFAULT_BRAND;
  const platform = opts.platform ?? detectPlatform(d.pages[0]?.platformSignals, d.siteUrl);
  const score = overallScore(d);
  const lh = homeLighthouse(d);
  const date = new Date(d.generatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  const first = actions.slice(0, 3);
  const buckets = (["Do first", "This month", "Later"] as const).map((b) => [b, actions.filter((a) => bucketOf(a) === b)] as const);
  const count = (s: Section) => actions.filter((a) => a.section === s).length;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand.name)} report: ${esc(d.organizationName)}</title>
<style>${fonts()}
:root{--ink:#17201b;--muted:#59625c;--line:#e3e7e3;--paper:#ffffff;--tint:#f5f8f6;--pine:#0b6b48;--pine-deep:#0f3326;--pine-soft:#e7f3ec;--amber:#9a5c0a;--amber-soft:#fbf1df}
*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact;background:var(--paper)}
body{margin:0;color:var(--ink);font:16px/1.65 "Public Sans",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
::selection{background:var(--pine-soft)}
main{max-width:780px;margin:0 auto;padding:56px 28px 72px}
h1,h2,.score-num,.t-num{font-family:Newsreader,Georgia,serif;font-weight:500;letter-spacing:-0.01em}
h1{font-size:36px;line-height:1.15;margin:6px 0 4px;text-wrap:balance}
h2{font-size:30px;line-height:1.2;margin:0 0 6px;text-wrap:balance;break-after:avoid}
h3{font-size:17px;font-weight:600;margin:32px 0 10px;break-after:avoid}
h4{font-size:17px;font-weight:600;line-height:1.4;margin:0}
p{margin:0}.muted{color:var(--muted)}a{color:var(--pine);text-underline-offset:3px}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;color:var(--pine-deep)}
.brand i{width:10px;height:10px;border-radius:50%;background:var(--pine);display:inline-block}
.brand-logo{height:36px;width:auto;max-width:180px;object-fit:contain;margin-right:6px}
.how-link{margin-top:8px;font-size:14px;font-weight:600}
.how-item{padding:18px 0;border-bottom:1px solid var(--line);break-inside:avoid}.how-item h3{margin:0 0 8px}
.how-steps{margin:0;padding-left:22px}.how-steps li{padding:3px 0;max-width:66ch}
pre.code{margin:8px 0 0;padding:14px 16px;border-radius:10px;background:var(--tint);border:1px solid var(--line);font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.byline{color:var(--muted);font-size:15px;word-break:break-word}
section{margin-top:64px}
.lead{color:var(--muted);font-size:17px;max-width:62ch;margin-bottom:8px}
/* Cover */
.cover{padding-bottom:8px}
.score{display:grid;grid-template-columns:auto 1fr;gap:28px;align-items:center;margin:40px 0 8px;padding:28px;border-radius:16px;background:var(--tint)}
.score-num{font-size:96px;line-height:.9}
.score-num small{font-family:"Public Sans",system-ui,sans-serif;font-size:16px;color:var(--muted);font-weight:400;letter-spacing:0;margin-left:6px}
.score-say{font-size:22px;line-height:1.35;font-weight:600;text-wrap:balance}
.score-sub{color:var(--muted);margin-top:6px}
.score.good .score-num{color:var(--pine)}
.area p{font-size:15px}.area b{font-weight:600;font-variant-numeric:tabular-nums}.area .meter{grid-column:1/-1}
.meter{display:block;height:6px;border-radius:99px;background:#eceeea;overflow:hidden}
.meter span{display:block;height:100%;border-radius:99px;background:var(--amber)}
.meter.good span{background:var(--pine)}
.start{margin-top:40px}
.steps{list-style:none;padding:0;margin:16px 0 0;counter-reset:s}
.steps li{counter-increment:s;display:grid;grid-template-columns:40px 1fr;gap:0 16px;align-items:center;padding:14px 0;border-top:1px solid var(--line);break-inside:avoid}
.steps li::before{content:counter(s);grid-row:span 2;width:36px;height:36px;border-radius:50%;background:var(--pine-deep);color:#fff;display:grid;place-items:center;font-weight:600}
.steps .meta{margin-top:2px;font-weight:400;color:var(--muted)}
/* Overview of the four sections */
.overview{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;break-inside:avoid}
.ov{display:flex;align-items:center;gap:12px;padding:14px 16px;border:1px solid var(--line);border-radius:12px;color:inherit;text-decoration:none;break-inside:avoid}
.ov strong{font-size:16px;flex:1;min-width:0}.ov .count{font-size:14px;color:var(--muted);white-space:nowrap}
.summary{margin-top:40px}
/* Fix cards */
.fixes{display:grid;gap:12px}
.fix{padding:20px 22px;border:1px solid var(--line);border-radius:14px;background:var(--paper);break-inside:avoid}
.fix-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.fix .why{color:var(--muted);margin-top:6px;max-width:64ch}
.meta{display:flex;flex-wrap:wrap;gap:4px 0;margin-top:12px;font-size:14px;font-weight:600}.meta span+span::before{content:"·";margin:0 10px;color:var(--muted)}
.where{margin-top:6px;font-size:14px;color:var(--muted);word-break:break-word}.where span{font-weight:600;color:var(--ink);margin-right:4px}
.prio{flex:none;font-size:13px;font-weight:600;padding:3px 10px;border-radius:99px;white-space:nowrap}
.prio-high{background:var(--amber-soft);color:#6e4106}.prio-mid{background:#eef1ee;color:var(--ink)}.prio-low{background:#f4f5f3;color:var(--muted)}
.ok-list{list-style:none;padding:0;margin:8px 0 0}
.ok-list li,.list li,.line{display:flex;gap:12px;align-items:flex-start;padding:8px 0}
.list{list-style:none;padding:0;margin:0}
.mk{flex:none;width:24px;height:24px;padding:3px;border-radius:50%;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.mk.ok{stroke:var(--pine);background:var(--pine-soft)}.mk.no{stroke:var(--amber);background:var(--amber-soft)}.mk.na{stroke:var(--muted);background:#eef1ee}
.yn{display:inline-flex;align-items:center;gap:8px}.yn .mk{width:20px;height:20px;padding:2px}
.empty{padding:18px 20px;border-radius:14px;background:var(--tint)}
/* Measures, tallies, tables */
.measures{display:grid;gap:4px;margin-bottom:8px}
.measure{display:grid;grid-template-columns:24px 1fr auto;gap:14px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line)}
.m-label{font-size:15px}.m-aim{font-size:13px;color:var(--muted)}.m-value{font-size:18px;font-weight:600;text-align:right;white-space:nowrap}
.tally{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin:4px 0 16px}
.t-num{font-size:40px;line-height:1}.t-num span{font-family:"Public Sans",system-ui,sans-serif;font-size:15px;color:var(--muted);font-weight:400}
.t-label{font-size:14px;color:var(--muted);margin:6px 0 8px}
.shots{display:grid;grid-template-columns:3fr 1fr;gap:16px;align-items:start;margin:20px 0 8px}
.shots figure{margin:0}.shots img{width:100%;display:block;border:1px solid var(--line);border-radius:12px}
figcaption{font-size:13px;color:var(--muted);margin-top:6px}
table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0}
th,td{text-align:left;padding:10px 12px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-weight:600;font-size:13px;color:var(--muted)}tbody th{font-weight:600;width:42%}
.num{text-align:right}.url{overflow-wrap:anywhere;color:var(--muted)}
.note{font-size:14px;color:var(--muted);margin-top:12px;max-width:68ch}.note b{color:var(--ink);font-weight:600}
/* To-do list */
.todo h3{margin-top:24px}
.todo-row{display:grid;grid-template-columns:22px 1fr auto;gap:14px;align-items:start;padding:12px 0;border-bottom:1px solid var(--line);break-inside:avoid}
.box{width:20px;height:20px;border:1.5px solid #9aa39d;border-radius:5px;margin-top:2px}
.todo-row p{font-weight:600}.todo-row .muted{font-weight:400;font-size:14px}
.todo-time{font-size:14px;color:var(--muted);text-align:right;max-width:200px}
.scope{padding:24px;border-radius:16px;background:var(--tint)}
.scope p+p{margin-top:10px}.scope ul{margin:10px 0 0;padding-left:20px}
.appendix{margin-top:80px;padding-top:40px;border-top:1px solid var(--line)}
footer{margin-top:56px;font-size:13px;color:var(--muted)}
@media (max-width:640px){main{padding:32px 18px 56px}h1{font-size:30px}.score{grid-template-columns:1fr;gap:12px;padding:22px}.score-num{font-size:76px}
.overview,.tally{grid-template-columns:1fr}.shots{grid-template-columns:1fr}.fix-head{flex-direction:column;gap:8px}.todo-row{grid-template-columns:22px 1fr}.todo-time{grid-column:2;text-align:left}
.appendix table{font-size:13px}}
@page{size:A4;margin:16mm 15mm}
@media print{main{max-width:none;padding:0 15mm}section{margin-top:44px}.appendix{break-before:page;margin-top:0;border-top:0;padding-top:0}.sec-head{break-inside:avoid;break-after:avoid}.sec-head+h3{break-before:avoid}.summary{margin-top:28px}.score{margin-top:28px}.ov{border-color:#d9ded9}}
</style></head><body><main>

<header class="cover">
${brandMark(brand, "website report")}
<h1>${esc(d.organizationName)}</h1>
<p class="byline">${esc(d.siteUrl)} · ${plural(d.pages.length, "page")} checked · ${esc(date)}</p>
${score !== null ? `<div class="score${score >= 70 ? " good" : ""}"><p class="score-num">${score}<small>out of 100</small></p><div><p class="score-say">${headline(score)}</p><p class="score-sub">${actions.length ? `We found ${plural(actions.length, "thing")} to fix. Start with the ${Math.min(3, actions.length) === 1 ? "one" : Math.min(3, actions.length)} below.` : "We found nothing that needs fixing right now."}</p></div></div>
<p class="note" style="margin-top:0">${lh ? `The score is the average of four homepage tests: ${(Object.keys(AREA) as (keyof typeof AREA)[]).map((k) => `${AREA[k].toLowerCase()} <b>${lh.scores[k]}</b>`).join(", ")}. ` : ""}It is a technical check, not a measure of rankings or donations.</p>` : `<div class="score"><div><p class="score-say">Your report is ready, without an overall score this time.</p><p class="score-sub">The speed and accessibility test could not run this time; the rest of the report is complete.</p></div></div>`}
${first.length ? `<div class="start"><h2>Start with these ${first.length === 1 ? "one" : first.length}</h2><ol class="steps">${first.map((a) => `<li><h4>${esc(a.title)}</h4><p class="meta"><span>${esc(a.effort)}</span><span>Who: ${esc(OWNER[a.owner])}</span></p></li>`).join("")}</ol></div>` : ""}
<div class="summary"><h2>Summary</h2><p class="lead">We looked at four parts of your website. Each one is explained below.</p>
<div class="overview">${SECTIONS.map((s) => { const n = count(s.name); return `<a class="ov" href="#${s.id}">${n ? MARK_NO : unchecked(d, s.name) ? MARK_NA : MARK_OK}<strong>${s.name}</strong><span class="count">${n ? `${plural(n, "thing")} to fix` : unchecked(d, s.name) ? "Not fully checked" : "Nothing to fix"}</span></a>`; }).join("")}</div></div>
</header>

${SECTIONS.map((s) => {
  const list = actions.filter((a) => a.section === s.name);
  const ok = working(d, s.name);
  return `<section class="area-page" id="${s.id}"><div class="sec-head"><h2>${s.name}</h2><p class="lead">${s.intro}</p></div>
${list.length ? `<h3>What to fix</h3><div class="fixes">${list.map((a) => fixCard(a, actions.indexOf(a), platform)).join("")}</div>` : unchecked(d, s.name) ? `<p class="empty line">${MARK_NA}Nothing to fix in the parts we could check.</p>` : `<p class="empty line">${MARK_OK}Nothing to fix in this area.</p>`}
${ok.length ? `<h3>What is already working</h3><ul class="ok-list">${ok.map((t) => `<li>${MARK_OK}<span>${t}</span></li>`).join("")}</ul>` : ""}
<h3>The details</h3>${sectionBody(d, s.name, actions)}</section>`;
}).join("\n")}

<section class="todo"><div class="sec-head"><h2>Your action plan</h2><p class="lead">Every fix in one list, in the order we suggest. Print it and tick each one off. "Your web person" is whoever looks after your website.</p></div>
${buckets.map(([b, list]) => list.length ? `<h3>${b}</h3>${list.map((a) => `<div class="todo-row"><span class="box" aria-hidden="true"></span><div><p>${esc(a.title)}</p><p class="muted">Who: ${esc(OWNER[a.owner])}</p></div><p class="todo-time">${esc(a.effort)}</p></div>`).join("")}` : "").join("")}
${actions.length ? "" : `<p class="empty line">${MARK_OK}Nothing to fix right now.</p>`}</section>

${howSection(d, actions, platform)}

${brand.doneForYou && actions.length ? `<section class="dfy"><div class="scope"><h2>Want us to make these fixes for you?</h2><p>${esc(brand.doneForYou)}</p></div></section>` : ""}

<section class="covers"><h2>What this report covers</h2><div class="scope">
<p>This report checks how ready your website is. It does not measure your search rankings, whether AI assistants mention you, donor confidence or donations. Search performance is not connected, and donor readiness is not assessed. Talk the findings through with your team before making changes.</p>
${d.notes.length ? `<p><strong>What we could not check</strong></p><ul>${d.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
</div></section>

<section class="appendix"><h2>Page by page</h2><p class="lead">For your web person: every page we checked, and what each one has.</p>
<table><thead><tr><th>Page</th><th>Title</th><th>Description</th><th>One main heading</th><th class="num">Words</th></tr></thead><tbody>
${d.pages.map((p) => `<tr><td class="url">${esc(path(p.url))}${p.status >= 400 ? ` <span class="yn">${MARK_NO}error ${p.status}</span>` : ""}</td><td>${p.title ? esc(p.title.slice(0, 70)) : yes(false)}</td><td>${yes(!!p.metaDescription)}</td><td>${yes(p.h1 === 1)}</td><td class="num">${p.words}</td></tr>`).join("")}
</tbody></table></section>

<footer>Prepared by ${esc(brand.name)} on ${esc(date)} for ${esc(d.organizationName)}.${brand.contact ? ` ${esc(brand.contact)}.` : ""}${lh ? " Speed and accessibility measured with Lighthouse and axe-core on a simulated mid-range phone." : ""} Score model ${SCORE_MODEL}.</footer>
</main></body></html>`;
}
