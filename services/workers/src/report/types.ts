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
}

export interface LighthouseResult {
  url: string;
  scores: { performance: number; seo: number; accessibility: number; bestPractices: number }; // 0-100
  metrics: { lcpMs?: number; cls?: number; tbtMs?: number };
  failed: { id: string; title: string }[];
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
  /** The same 7 checks as the free audit, on the homepage. null = they could not run. */
  visibility?: VisibilityResult | null;
}

export interface VisibilityResult {
  score: number;
  scoreModel: string;
  checks: { checkId: string; weight: number; passed: boolean; detail: string }[];
}

/** Bump when the way the overall score is calculated changes, so old reports stay explainable.
 * Since 2026-12 the overall score is the shared visibility score (docs/specs/backend.md B4);
 * reports stored with "2026-10.1" used the Lighthouse mean, now `summary.health`. */
export { VISIBILITY_SCORE_MODEL as SCORE_MODEL } from "@sector/shared/visibility-score";

export type Impact = "high" | "medium" | "low";
export interface Action {
  title: string;
  why: string;
  impact: Impact;
  effort: string;
  owner: "You" | "Your web person" | "SEctOr (WordPress)";
  where: string[];
  section: "Search" | "Website health" | "Accessibility" | "Social and sharing";
}
