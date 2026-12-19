// Builds the public sample report (apps/web/public/sample-full-report.pdf) with the real
// renderer, so the sample always matches what a Starter customer receives.
// Every fact below is made up; "Asha Foundation" is fictional and says so in the report.
//
//   pnpm --filter @sector/workers exec tsx scripts/sample-report.ts [--html out.html]

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { buildActions } from "../src/report/analysis.js";
import { renderReportHtml } from "../src/report/render.js";
import type { PageFacts, ReportData } from "../src/report/types.js";

const SITE = "https://ashafoundation.example.org";
const page = (path: string, title: string, over: Partial<PageFacts> = {}): PageFacts => ({
  url: SITE + path, status: 200, title, metaDescription: "", canonical: SITE + path, lang: "en", hasViewport: true, h1: 1, h2: 3,
  jsonLdTypes: [], images: 6, imagesMissingAlt: 0, words: 420, internalLinks: [], socialLinks: [], og: {}, ...over,
});

const pages: PageFacts[] = [
  page("/", "Asha Foundation", { metaDescription: "Evening reading circles and teacher training in 140 villages across Karnataka.", h1: 0, imagesMissingAlt: 5, images: 14 }),
  page("/about", "About us | Asha Foundation", { metaDescription: "Who we are and how we work." }),
  page("/programmes", "Programmes | Asha Foundation"),
  page("/programmes/reading-circles", "Evening reading circles", { words: 610 }),
  page("/programmes/teacher-training", "Teacher training", { imagesMissingAlt: 3 }),
  page("/stories", "Stories | Asha Foundation", { h1: 0 }),
  page("/stories/meena", "Meena's reading circle", { words: 880 }),
  page("/stories/kanakapura", "Kanakapura libraries", { words: 540 }),
  page("/donate", "Donate | Asha Foundation", { words: 90 }),
  page("/volunteer", "Volunteer with us", { words: 260 }),
  page("/team", "Asha Foundation"),
  page("/board", "Asha Foundation", { words: 70 }),
  page("/reports", "Annual reports", { words: 120 }),
  page("/contact", "Contact us", { metaDescription: "Write to us or visit our Bengaluru office." }),
  page("/faq", "Questions people ask", { words: 720 }),
  page("/partners", "Our partners"),
  page("/careers", "Careers", { words: 140 }),
  page("/media", "In the news"),
  page("/privacy", "Privacy policy", { lang: "" }),
  page("/80g", "Tax benefits (80G)", { words: 180 }),
];

const MOCK = `<!doctype html><html><head><style>
body{margin:0;font-family:Georgia,serif;background:#fffdf7;color:#1d2a22}
nav{display:flex;justify-content:space-between;align-items:center;padding:14px 28px;background:#2d5a44;color:#fff;font:600 14px system-ui}
nav span b{background:#e8a33d;color:#1d2a22;padding:5px 12px;border-radius:4px;margin-left:12px}
.hero{padding:48px 28px;background:linear-gradient(120deg,#f5e7c8,#dfe9dc)}h1{font-size:40px;margin:0 0 10px}
p{font:15px/1.5 system-ui;max-width:520px}.stats{display:flex;gap:14px;padding:24px 28px;flex-wrap:wrap}
.stats div{background:#fff;border:1px solid #e6e1d4;padding:14px 18px;font:600 14px system-ui;flex:1;min-width:120px}
</style></head><body><nav><span>Asha Foundation</span><span>About · Programmes · Stories <b>Donate</b></span></nav>
<div class="hero"><h1>Every child reads by age 8</h1><p>Evening reading circles and teacher training in 140 villages across Karnataka since 2011.</p></div>
<div class="stats"><div>12,400 children reached</div><div>640 teachers trained</div><div>140 village libraries</div></div></body></html>`;

async function main() {
  const browser = await chromium.launch();
  try {
    const shot = async (width: number, height: number) => {
      const p = await browser.newPage({ viewport: { width, height } });
      await p.setContent(MOCK);
      const buf = await p.screenshot({ type: "jpeg", quality: 70 });
      await p.close();
      return buf.toString("base64");
    };
    const data: ReportData = {
      siteUrl: SITE + "/", organizationName: "Asha Foundation (sample)", generatedAt: new Date().toISOString(), pages,
      brokenLinks: [
        { url: SITE + "/annual-report-2023.pdf", status: 404, foundOn: SITE + "/reports" },
        { url: SITE + "/events/walkathon-2024", status: 404, foundOn: SITE + "/stories" },
      ],
      unreachable: [],
      lighthouse: [{ url: SITE + "/", scores: { performance: 38, seo: 72, accessibility: 76, bestPractices: 74 }, metrics: { lcpMs: 5800, cls: 0.18, tbtMs: 920 }, failed: [] }],
      axe: [
        { id: "color-contrast", impact: "serious", help: "Elements must meet minimum color contrast ratio thresholds", nodes: 14 },
        { id: "image-alt", impact: "critical", help: "Images must have alternate text", nodes: 5 },
        { id: "link-name", impact: "serious", help: "Links must have discernible text", nodes: 3 },
        { id: "target-size", impact: "moderate", help: "Touch targets must have sufficient size", nodes: 6 },
      ],
      screenshots: { desktop: await shot(1280, 720), mobile: await shot(390, 844) },
      social: [
        { platform: "Facebook", url: "https://www.facebook.com/ashafoundation.sample", state: "ok" },
        { platform: "Instagram", url: "https://www.instagram.com/asha.sample", state: "ok" },
        { platform: "LinkedIn", url: "https://www.linkedin.com/company/asha-sample", state: "unchecked" },
        { platform: "YouTube", url: "https://www.youtube.com/@asha-sample-old", state: "broken" },
      ],
      notes: ["This is a sample report built from made-up data to show what you receive. Asha Foundation is fictional."],
    };
    const html = renderReportHtml(data, buildActions(data));
    const htmlOut = process.argv.indexOf("--html");
    if (htmlOut > 0 && process.argv[htmlOut + 1]) writeFileSync(process.argv[htmlOut + 1]!, html);
    const p = await browser.newPage();
    await p.setContent(html, { waitUntil: "load" });
    // Same print settings as the worker's renderPdf.
    const pdf = await p.pdf({
      format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>",
      footerTemplate: `<div style="width:100%;font:9px system-ui;color:#5b6058;padding:0 15mm;display:flex;justify-content:space-between"><span>SEctOr website report</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      margin: { top: "14mm", bottom: "16mm", left: "0", right: "0" },
    });
    const out = fileURLToPath(new URL("../../../apps/web/public/sample-full-report.pdf", import.meta.url));
    writeFileSync(out, pdf);
    console.log(`wrote ${out} (${Math.round(pdf.length / 1024)} KB)`);
  } finally {
    await browser.close();
  }
}

void main();
