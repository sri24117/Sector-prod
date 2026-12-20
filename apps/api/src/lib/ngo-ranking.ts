// Platform-admin NGO ranking (docs/plans/feature-spec-platform-admin-ngo-ranking.md).
//
// Pure and deterministic: no database, no clock except the `now` you pass in. The admin route loads
// each organization's raw signals and this module turns them into one 0-100 score and a rank.
//
// The ranking is a SHORTLIST AID for the platform operator, not a verdict on an NGO. It only sees
// what SEctOr records: the SEctOr website audit score, content exported from the calendar, and
// (once the impact tables exist) monthly impact figures. It says nothing about governance,
// finances or programme quality, which is why CSR due diligence stays a human step.

export interface ScorePoint { at: Date; score: number }   // SEctOr website audit, 0-100
export interface ImpactPoint { month: string; value: number } // "YYYY-MM", one figure per month

export interface NgoSignals {
  organizationId: string;
  name: string;
  /** Audit scores inside the window, any order. */
  scores: ScorePoint[];
  /** Most recent audit even if it is older than the window (level only, no trend). */
  latestScore: ScorePoint | null;
  /** "YYYY-MM-DD" days on which exported content was scheduled, inside the window. */
  postingDays: string[];
  /** Monthly impact figures inside the window. Empty until the impact tables land. */
  impact: ImpactPoint[];
}

// ---------------------------------------------------------------------------------------------
// DEFAULTS. HUMAN DECISION REQUIRED: every number below is a starting point for the operator to
// tune, not a researched constant. Change them here; the API echoes them back with each ranking
// so a shortlist always says which settings produced it.
// ---------------------------------------------------------------------------------------------
export const DEFAULT_RANKING_CONFIG = {
  /** How much each signal counts. Missing signals are left out and the rest re-weighted. */
  weights: { website: 0.4, impact: 0.35, posting: 0.25 },
  /** Inside each signal: current level vs. improvement over the window. Higher trend = movers rise. */
  levelShare: 0.4,
  trendShare: 0.6,
  /** Look-back window for trends. */
  windowDays: 90,
  /** Website: a gain of this many audit points over the window counts as the best possible trend. */
  websiteFullTrendPoints: 20,
  /** Posting: this many exported posts a month counts as a full level. */
  postsPerMonthTarget: 8,
  /** Impact: this much month-on-month growth (0.5 = +50%) counts as the best possible trend. */
  impactFullTrendGrowth: 0.5,
  /** With fewer signals than this backed by real data, the NGO is flagged as thin and ranked after the rest. */
  minSignalsWithData: 2,
} as const;

export type RankingConfig = {
  weights: { website: number; impact: number; posting: number };
  levelShare: number; trendShare: number; windowDays: number;
  websiteFullTrendPoints: number; postsPerMonthTarget: number; impactFullTrendGrowth: number; minSignalsWithData: number;
};

export type SignalKey = "website" | "impact" | "posting";

export interface Component {
  /** 0-100 blend of level and trend for this signal. */
  score: number;
  level: number; // 0-1
  trend: number | null; // 0-1 (0.5 = flat), null when there is not enough history
}

export interface RankedNgo {
  rank: number;
  organizationId: string;
  name: string;
  /** 0-100 overall, null when there is no signal at all. */
  score: number | null;
  /** Share of total weight backed by real data (0-1). Zero posts counts in the score but not here. */
  coverage: number;
  thinData: boolean;
  components: Partial<Record<SignalKey, Component>>;
  missing: SignalKey[];
  facts: {
    latestWebsiteScore: number | null;
    websiteChange: number | null; // points gained over the window
    postsPerMonth: number;
    postsChange: number | null; // second half of window minus first half, posts per month
    impactMonthsReported: number;
    impactGrowth: number | null; // latest month vs. average of earlier months, as a fraction
  };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** Maps a signed change in [-1, 1] to [0, 1], where 0.5 means flat. */
const centre = (x: number) => (clamp(x, -1, 1) + 1) / 2;
const round1 = (x: number) => Math.round(x * 10) / 10;

function blend(level: number, trend: number | null, cfg: RankingConfig): Component {
  const value = trend === null ? level : cfg.levelShare * level + cfg.trendShare * trend;
  return { score: Math.round(clamp(value, 0, 1) * 100), level: round1(level * 100) / 100, trend: trend === null ? null : round1(trend * 100) / 100 };
}

function website(s: NgoSignals, cfg: RankingConfig) {
  const series = [...s.scores].sort((a, b) => a.at.getTime() - b.at.getTime());
  const latest = series.at(-1) ?? s.latestScore;
  if (!latest) return { component: null, latest: null, change: null };
  const change = series.length >= 2 ? series.at(-1)!.score - series[0]!.score : null;
  const trend = change === null ? null : centre(change / cfg.websiteFullTrendPoints);
  return { component: blend(clamp(latest.score, 0, 100) / 100, trend, cfg), latest: latest.score, change };
}

function posting(s: NgoSignals, now: Date, cfg: RankingConfig) {
  const dayMs = 86_400_000;
  const start = now.getTime() - cfg.windowDays * dayMs;
  const mid = now.getTime() - (cfg.windowDays / 2) * dayMs;
  const times = s.postingDays.map((d) => Date.parse(`${d}T00:00:00Z`)).filter((t) => Number.isFinite(t) && t >= start && t <= now.getTime());
  const months = cfg.windowDays / 30;
  const perMonth = times.length / months;
  const earlier = times.filter((t) => t < mid).length / (months / 2);
  const recent = times.filter((t) => t >= mid).length / (months / 2);
  // No posts at all is a real (low) level, not missing data: SEctOr recorded nothing exported.
  const level = clamp(perMonth / cfg.postsPerMonthTarget, 0, 1);
  const trend = times.length === 0 ? null : centre((recent - earlier) / Math.max(earlier, 1));
  return { component: blend(level, trend, cfg), perMonth: round1(perMonth), change: times.length === 0 ? null : round1(recent - earlier) };
}

function impact(s: NgoSignals, cfg: RankingConfig) {
  const byMonth = new Map<string, number>();
  for (const p of s.impact) if (Number.isFinite(p.value) && p.value >= 0) byMonth.set(p.month, p.value);
  const months = [...byMonth.keys()].sort();
  if (months.length === 0) return { component: null, reported: 0, growth: null };
  // Impact units differ between NGOs (children taught, meals served), so only consistency of
  // reporting and relative growth are compared, never the raw numbers.
  const expectedMonths = Math.max(1, Math.round(cfg.windowDays / 30));
  const level = clamp(months.length / expectedMonths, 0, 1);
  let growth: number | null = null;
  if (months.length >= 2) {
    const latest = byMonth.get(months.at(-1)!)!;
    const earlier = months.slice(0, -1).map((m) => byMonth.get(m)!);
    const avg = earlier.reduce((a, b) => a + b, 0) / earlier.length;
    growth = avg > 0 ? (latest - avg) / avg : latest > 0 ? 1 : 0;
  }
  const trend = growth === null ? null : centre(growth / cfg.impactFullTrendGrowth);
  return { component: blend(level, trend, cfg), reported: months.length, growth: growth === null ? null : Math.round(growth * 100) / 100 };
}

export function scoreNgo(s: NgoSignals, now: Date, cfg: RankingConfig = DEFAULT_RANKING_CONFIG): Omit<RankedNgo, "rank"> {
  const w = website(s, cfg), p = posting(s, now, cfg), i = impact(s, cfg);
  const components: Partial<Record<SignalKey, Component>> = {};
  if (w.component) components.website = w.component;
  if (i.component) components.impact = i.component;
  // Posting only counts when the NGO has some other signal: an org that never ran an audit and
  // never used the calendar would otherwise rank on "0 posts" alone.
  if (w.component || i.component || p.change !== null) components.posting = p.component;

  const keys = Object.keys(components) as SignalKey[];
  const totalWeight = cfg.weights.website + cfg.weights.impact + cfg.weights.posting;
  const usedWeight = keys.reduce((sum, k) => sum + cfg.weights[k], 0);
  const score = usedWeight > 0 ? Math.round(keys.reduce((sum, k) => sum + cfg.weights[k] * components[k]!.score, 0) / usedWeight) : null;
  const withData = keys.filter((k) => k !== "posting" || p.change !== null);
  const coverage = totalWeight > 0 ? Math.round((withData.reduce((sum, k) => sum + cfg.weights[k], 0) / totalWeight) * 100) / 100 : 0;
  return {
    organizationId: s.organizationId, name: s.name, score, coverage, thinData: withData.length < cfg.minSignalsWithData, components,
    missing: (["website", "impact", "posting"] as SignalKey[]).filter((k) => !components[k]),
    facts: { latestWebsiteScore: w.latest, websiteChange: w.change, postsPerMonth: p.perMonth, postsChange: p.change, impactMonthsReported: i.reported, impactGrowth: i.growth },
  };
}

/**
 * Ranks NGOs best first. Thin-data NGOs sort after every NGO with enough data, so a single lucky
 * audit cannot top the CSR shortlist. Ties: bigger website gain first, then name.
 */
export function rankNgos(all: NgoSignals[], now: Date, cfg: RankingConfig = DEFAULT_RANKING_CONFIG): RankedNgo[] {
  return all
    .map((s) => scoreNgo(s, now, cfg))
    .sort((a, b) =>
      Number(a.score === null) - Number(b.score === null) ||
      Number(a.thinData) - Number(b.thinData) ||
      (b.score ?? 0) - (a.score ?? 0) ||
      (b.facts.websiteChange ?? 0) - (a.facts.websiteChange ?? 0) ||
      a.name.localeCompare(b.name))
    .map((r, index) => ({ ...r, rank: index + 1 }));
}
