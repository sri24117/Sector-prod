// The one headline score SEctOr shows: the free audit and the full report both use it
// (docs/specs/backend.md B4; founder decision 2026-12-11: the 7 visibility checks with
// the existing weights, Lighthouse shown separately as "website health").
// Pure and deterministic: no I/O, no LLM.

/** Bump when a check, a weight or the formula changes, so stored scores stay explainable. */
export const VISIBILITY_SCORE_MODEL = "visibility-2026-12.1";

export const VISIBILITY_WEIGHTS = {
  schema: 20,
  robots_txt_ai_block: 15,
  llms_txt: 5,
  heading_hierarchy: 15,
  faq_pairs: 20,
  front_loaded_stat: 15,
  freshness: 10,
} as const;

export type VisibilityCheckId = keyof typeof VISIBILITY_WEIGHTS;
export const VISIBILITY_CHECK_IDS = Object.keys(VISIBILITY_WEIGHTS) as VisibilityCheckId[];

/** 0 to 100. A passed check earns its weight; a failed or missing one earns nothing. */
export function visibilityScore(checks: { checkId: string; passed: boolean }[]): number {
  const passed = new Set(checks.filter((c) => c.passed).map((c) => c.checkId));
  return VISIBILITY_CHECK_IDS.reduce((sum, id) => sum + (passed.has(id) ? VISIBILITY_WEIGHTS[id] : 0), 0);
}
