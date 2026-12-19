import { describe, it, expect } from "vitest";
import { buildActions } from "../src/report/analysis.js";
import { renderReportHtml } from "../src/report/render.js";
import { detectPlatform, SITE_PLATFORMS } from "../src/report/platform.js";
import { fixStepsFor, KNOWN_ACTION_IDS } from "../src/report/fix-steps.js";
import { loadBrand, logoDataUri, MAX_LOGO_BYTES } from "../src/report/brand.js";
import type { Action, PageFacts, ReportData } from "../src/report/types.js";

const page = (over: Partial<PageFacts> = {}): PageFacts => ({
  url: "https://ngo.example.org/", status: 200, title: "Asha Foundation", metaDescription: "We teach children to read.", canonical: "https://ngo.example.org/",
  lang: "en", hasViewport: true, h1: 1, h2: 3, jsonLdTypes: ["NGO"], images: 4, imagesMissingAlt: 0, words: 600, internalLinks: [], socialLinks: [],
  og: { title: "Asha", description: "Reading", image: "https://ngo.example.org/og.jpg" }, twitterCard: "summary_large_image", ...over,
});

const data = (over: Partial<ReportData> = {}): ReportData => ({
  siteUrl: "https://ngo.example.org/", organizationName: "Asha Foundation", generatedAt: "2026-12-19T10:00:00.000Z",
  pages: [page()], brokenLinks: [], unreachable: [], lighthouse: [{ url: "https://ngo.example.org/", scores: { performance: 90, seo: 95, accessibility: 92, bestPractices: 100 }, metrics: { lcpMs: 1800, cls: 0.02, tbtMs: 100 }, failed: [] }],
  axe: [], screenshots: {}, social: [], notes: [], ...over,
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("platform detection", () => {
  it("reads the generator tag first", () => {
    expect(detectPlatform(["generator:WordPress 6.5.2"])).toBe("wordpress");
    expect(detectPlatform(["generator:Wix.com Website Builder"])).toBe("wix");
    expect(detectPlatform(["generator:Squarespace 7.1"])).toBe("squarespace");
    expect(detectPlatform(["generator:Webflow"])).toBe("webflow");
    expect(detectPlatform(["generator:Blogger"])).toBe("blogger");
  });

  it("falls back to asset hosts, then to custom", () => {
    expect(detectPlatform(["host:static.wixstatic.com", "host:www.google-analytics.com"])).toBe("wix");
    expect(detectPlatform(["host:cdn.shopify.com"])).toBe("shopify");
    expect(detectPlatform(["host:assets-global.website-files.com"])).toBe("webflow");
    expect(detectPlatform(["host:images.squarespace-cdn.com"])).toBe("squarespace");
    expect(detectPlatform(["wp-path", "host:ngo.example.org"])).toBe("wordpress");
    expect(detectPlatform(["host:ngo.example.org", "host:fonts.googleapis.com"])).toBe("custom");
    expect(detectPlatform([])).toBe("custom");
  });

  it("knows builder subdomains, and says unknown for reports made before detection", () => {
    expect(detectPlatform([], "https://asha.wixsite.com/home")).toBe("wix");
    expect(detectPlatform(undefined, "https://asha.blogspot.com/")).toBe("blogger");
    expect(detectPlatform(undefined, "https://sites.google.com/view/asha")).toBe("google_sites");
    expect(detectPlatform(undefined, "https://ngo.example.org/")).toBe("unknown");
  });
});

describe("fix steps", () => {
  const ctx = { organizationName: "Asha Foundation", siteUrl: "https://ngo.example.org/about", socialUrls: ["https://instagram.com/asha.ngo"] };
  const action = (id: string): Action => ({ id, title: id, why: "", impact: "medium", effort: "", owner: "You", where: [], section: "Search" });

  it("has steps for every fix on every platform", () => {
    for (const platform of SITE_PLATFORMS) for (const id of KNOWN_ACTION_IDS) {
      const f = fixStepsFor(action(id), platform, ctx);
      expect(f.steps.length, `${id} on ${platform}`).toBeGreaterThan(0);
      for (const step of f.steps) expect(step.trim().length, `${id} on ${platform}`).toBeGreaterThan(10);
    }
  });

  it("writes a ready-to-paste organization block for custom sites", () => {
    const f = fixStepsFor(action("structured-data"), "custom", ctx);
    const json = JSON.parse(f.snippet!.code.replace(/^<script type="application\/ld\+json">\n/, "").replace(/\n<\/script>$/, ""));
    expect(json).toEqual({ "@context": "https://schema.org", "@type": "NGO", name: "Asha Foundation", url: "https://ngo.example.org/", sameAs: ["https://instagram.com/asha.ngo"] });
  });

  it("cannot be broken out of by a hostile organization name", () => {
    const evil = { ...ctx, organizationName: `</script><script>alert(1)</script>" onload="x` };
    const ld = fixStepsFor(action("structured-data"), "custom", evil).snippet!.code;
    expect(ld.match(/<\/script>/g)).toHaveLength(1);
    const og = fixStepsFor(action("share-preview"), "custom", evil).snippet!.code;
    expect(og).not.toContain(`" onload="`);
    expect(og).not.toContain("<script>");
  });

  it("says plainly when a platform cannot take head code", () => {
    const f = fixStepsFor(action("structured-data"), "google_sites", ctx);
    expect(f.snippet).toBeUndefined();
    expect(f.steps[0]).toMatch(/does not allow code/);
  });

  it("maps accessibility rules to the matching fix, and gives other rules general steps", () => {
    expect(fixStepsFor(action("axe-image-alt"), "wix", ctx).steps[0]).toMatch(/What's in the image/);
    expect(fixStepsFor(action("axe-color-contrast"), "wix", ctx).steps.join(" ")).toMatch(/axe or WAVE/);
  });
});

describe("who does the structured-data fix", () => {
  const noSchema = (signals?: string[]) => data({ pages: [page({ jsonLdTypes: [], platformSignals: signals })] });
  const owner = (d: ReportData) => buildActions(d).find((a) => a.id === "structured-data")!.owner;

  it("is SEctOr on WordPress and on reports from before detection", () => {
    expect(owner(noSchema(["generator:WordPress 6.5"]))).toBe("SEctOr (WordPress)");
    expect(owner(noSchema(undefined))).toBe("SEctOr (WordPress)");
  });

  it("is the NGO's web person on every other platform", () => {
    expect(owner(noSchema(["generator:Wix.com Website Builder"]))).toBe("Your web person");
    expect(owner(noSchema(["host:ngo.example.org"]))).toBe("Your web person");
  });

  it("every action has an id", () => {
    const d = data({ pages: [page({ jsonLdTypes: [], title: "", metaDescription: "", h1: 0, imagesMissingAlt: 2, words: 20, lang: "", hasViewport: false, og: {} })], siteUrl: "http://ngo.example.org/",
      brokenLinks: [{ url: "https://ngo.example.org/old", status: 404, foundOn: "https://ngo.example.org/" }], axe: [{ id: "color-contrast", impact: "serious", help: "Contrast", nodes: 3 }] });
    const actions = buildActions(d);
    expect(actions.length).toBeGreaterThan(8);
    for (const a of actions) expect(a.id).toMatch(/^[a-z0-9-]+$/);
  });
});

describe("branded report", () => {
  it("prints the configured name, logo and contact line, and the platform steps", () => {
    const brand = { name: "Jyutrix", logoDataUri: logoDataUri("logo.png", PNG) as { uri: string }, contact: "jyutrix.io", doneForYou: "Reply to this report and we will make the fixes for you." };
    const d = data({ pages: [page({ jsonLdTypes: [], platformSignals: ["generator:Wix.com Website Builder"] })] });
    const html = renderReportHtml(d, buildActions(d), { brand: { ...brand, logoDataUri: brand.logoDataUri.uri } });
    expect(html).toContain(`<title>Jyutrix report: Asha Foundation</title>`);
    expect(html).toContain(`class="brand-logo" src="data:image/png;base64,`);
    expect(html).toContain("Prepared by Jyutrix");
    expect(html).toContain("jyutrix.io");
    expect(html).toContain("How to make each fix on Wix");
    expect(html).toContain(`href="#how-0"`);
    expect(html).toContain(`id="how-0"`);
    expect(html).toContain("Want us to make these fixes for you?");
    expect(html).not.toContain("SEctOr can do this on WordPress");
    expect(html).not.toMatch(/<script/i);
  });

  it("keeps the old look with no brand set", () => {
    const html = renderReportHtml(data(), buildActions(data()));
    expect(html).toContain("SEctOr website report");
    expect(html).not.toContain("Want us to make these fixes for you?");
  });
});

describe("brand settings", () => {
  it("accepts a real PNG, SVG or JPEG and refuses anything else", () => {
    expect(logoDataUri("a.png", PNG)).toHaveProperty("uri");
    expect(logoDataUri("a.svg", Buffer.from(`<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>`))).toHaveProperty("uri");
    expect(logoDataUri("a.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toHaveProperty("uri");
    expect(logoDataUri("a.gif", PNG)).toHaveProperty("error");
    expect(logoDataUri("a.png", Buffer.from("<svg></svg>"))).toHaveProperty("error");
    expect(logoDataUri("a.svg", Buffer.from("<html><svg></svg></html>"))).toHaveProperty("error");
    expect(logoDataUri("a.png", Buffer.alloc(MAX_LOGO_BYTES + 1, 0x89))).toHaveProperty("error");
  });

  it("falls back to the plain name when the logo cannot be used, and trims long lines", () => {
    const warnings: string[] = [];
    const brand = loadBrand({ REPORT_BRAND_NAME: "  Jyutrix  ", REPORT_BRAND_LOGO: "/missing.png", REPORT_BRAND_CONTACT: "x".repeat(500) }, () => { throw new Error("ENOENT"); }, (m) => warnings.push(m));
    expect(brand.name).toBe("Jyutrix");
    expect(brand.logoDataUri).toBeNull();
    expect(brand.contact).toHaveLength(160);
    expect(warnings).toHaveLength(1);
    expect(loadBrand({}).name).toBe("SEctOr");
  });
});
