// Data gathered for a full report (spec 2026-10-04-full-report-design.md).

export interface PageFacts {
  url: string;
  status: number;
  title: string;
  metaDescription: string;
  canonical: string;
  lang: string;
  hasViewport: boolean;
  h1: number;
  h2: number;
  jsonLdTypes: string[];
  images: number;
  imagesMissingAlt: number;
  words: number;
  internalLinks: string[];
  socialLinks: string[];
  og: { title?: string; description?: string; image?: string };
  twitterCard?: string;
  // Generator tag and asset hosts, for platform detection (platform.ts). Absent on reports made before it existed.
  platformSignals?: string[];
}

export interface LighthouseResult {
  url: string;
  scores: { performance: number; seo: number; accessibility: number; bestPractices: number }; // 0-100
  metrics: { lcpMs?: number; cls?: number; tbtMs?: number };
  failed: { id: string; title: string }[];
  /** The page stayed blank to the first run (content fades in), so this was measured with animations off. */
  animationsOff?: boolean;
}

export interface AxeViolation { id: string; impact: "minor" | "moderate" | "serious" | "critical" | null; help: string; nodes: number }

export interface SocialProfile { platform: string; url: string; state: "ok" | "broken" | "unchecked" }

export interface ReportData {
  siteUrl: string;
  organizationName: string;
  generatedAt: string;
  pages: PageFacts[];
  brokenLinks: { url: string; status: number; foundOn: string }[]; // the server answered with an error (4xx/5xx)
  unreachable: { url: string; foundOn: string }[]; // did not load in time: not proof the link is broken
  lighthouse: LighthouseResult[];
  axe: AxeViolation[] | null; // null = the scan could not run, which is not the same as "no problems"
  screenshots: { desktop?: string; mobile?: string }; // base64 JPEG
  social: SocialProfile[];
  notes: string[]; // anything we could not check, said plainly
}

/** Bump when the way the overall score is calculated changes, so old reports stay explainable. */
export const SCORE_MODEL = "2026-10.1";

export type Impact = "high" | "medium" | "low";
export interface Action {
  /** Stable key for the fix, used to look up platform-specific steps (fix-steps.ts). Accessibility checks use "axe-<rule id>". */
  id: string;
  title: string;
  why: string;
  impact: Impact;
  effort: string;
  owner: "You" | "Your web person" | "SEctOr (WordPress)";
  where: string[];
  section: "Search" | "Website health" | "Accessibility" | "Social and sharing";
}
