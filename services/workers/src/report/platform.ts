// Which website builder a site is probably made with, from what the crawler saw on the homepage:
// the generator meta tag and the hosts its scripts, stylesheets and images load from.
// Deterministic (CLAUDE.md section 2). A theme can hide its platform, so the report says "probably".

export const SITE_PLATFORMS = ["wordpress", "wix", "squarespace", "shopify", "webflow", "blogger", "google_sites", "custom", "unknown"] as const;
export type SitePlatform = (typeof SITE_PLATFORMS)[number];

export const PLATFORM_NAMES: Readonly<Record<SitePlatform, string>> = {
  wordpress: "WordPress", wix: "Wix", squarespace: "Squarespace", shopify: "Shopify", webflow: "Webflow",
  blogger: "Blogger", google_sites: "Google Sites", custom: "a custom-built website", unknown: "your website",
};

const RULES: { platform: Exclude<SitePlatform, "custom" | "unknown">; generator: RegExp; asset: RegExp; site: RegExp }[] = [
  { platform: "wordpress", generator: /wordpress/i, asset: /^$/, site: /(^|\.)wordpress\.com$/ },
  { platform: "wix", generator: /wix\.com|\bwix\b/i, asset: /(^|\.)(wixstatic\.com|parastorage\.com)$/, site: /(^|\.)wixsite\.com$/ },
  { platform: "squarespace", generator: /squarespace/i, asset: /(^|\.)(squarespace\.com|squarespace-cdn\.com|sqspcdn\.com)$/, site: /(^|\.)squarespace\.com$/ },
  { platform: "shopify", generator: /shopify/i, asset: /(^|\.)(cdn\.shopify\.com|shopifycdn\.com)$/, site: /(^|\.)myshopify\.com$/ },
  { platform: "webflow", generator: /webflow/i, asset: /(^|\.)(website-files\.com|webflow\.com)$/, site: /(^|\.)webflow\.io$/ },
  { platform: "blogger", generator: /blogger/i, asset: /(^|\.)(blogblog\.com|blogger\.com)$/, site: /(^|\.)blogspot\.com$/ },
  { platform: "google_sites", generator: /google sites/i, asset: /^$/, site: /^sites\.google\.com$/ },
];

/**
 * signals: "generator:<content>", "host:<asset host>" and "wp-path" (an asset under /wp-content/ or
 * /wp-includes/), as collected in collect.ts. Undefined means the report predates detection.
 */
export function detectPlatform(signals: string[] | undefined, siteUrl?: string): SitePlatform {
  let siteHost = "";
  try { siteHost = siteUrl ? new URL(siteUrl).hostname.toLowerCase() : ""; } catch { /* keep empty */ }
  const bySite = RULES.find((r) => siteHost && r.site.test(siteHost));
  if (bySite) return bySite.platform;
  if (!signals) return "unknown";
  const generators = signals.filter((s) => s.startsWith("generator:")).map((s) => s.slice(10));
  const byGenerator = RULES.find((r) => generators.some((g) => r.generator.test(g)));
  if (byGenerator) return byGenerator.platform;
  if (signals.includes("wp-path")) return "wordpress";
  const hosts = signals.filter((s) => s.startsWith("host:")).map((s) => s.slice(5).toLowerCase());
  const counts = RULES.map((r) => ({ platform: r.platform, n: hosts.filter((h) => r.asset.test(h)).length })).filter((c) => c.n > 0);
  counts.sort((a, b) => b.n - a.n);
  return counts[0]?.platform ?? "custom";
}
