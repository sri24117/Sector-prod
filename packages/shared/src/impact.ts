// Impact and donor reporting rules (build plan 2026-12-19, section 2). Pure and deterministic, shared by
// the API (validation, summaries) and the worker (report PDFs). Follows the truthfulness contract in
// docs/plans/feature-spec-fundraising-and-donor-reporting.md section 5: aggregate figures only, months
// in Asia/Kolkata, "Not recorded" is never zero, percentages are never added up, and every figure is
// organisation-reported. Nothing here calls an AI model.

export const INDICATOR_KINDS = ["activity", "output", "outcome"] as const;
export type IndicatorKind = (typeof INDICATOR_KINDS)[number];
export const INDICATOR_UNITS = ["count", "inr", "percent"] as const;
export type IndicatorUnit = (typeof INDICATOR_UNITS)[number];

export const KIND_LABELS: Readonly<Record<IndicatorKind, string>> = { activity: "Activity", output: "Output", outcome: "Outcome" };

/** Longest period one report can cover, in months. */
export const MAX_REPORT_MONTHS = 24;
export const LIMITS = { programmes: 50, indicatorsPerProgramme: 25, name: 120, description: 2000, sourceLabel: 200, note: 2000, method: 500 } as const;

// Companies Act 2013, Schedule VII areas, shortened for display. The code is the clause number.
// HUMAN DECISION REQUIRED (D07): check these against the current schedule on mca.gov.in before the first CSR report is sold.
export const SCHEDULE_VII = [
  { code: "i", label: "Hunger, poverty, malnutrition, health care, sanitation and safe drinking water" },
  { code: "ii", label: "Education, special education, vocational skills and livelihoods" },
  { code: "iii", label: "Gender equality, women's empowerment, homes for women, orphans and older people, and reducing inequality" },
  { code: "iv", label: "Environmental sustainability, ecological balance, animal welfare and conservation" },
  { code: "v", label: "National heritage, art and culture, public libraries and traditional crafts" },
  { code: "vi", label: "Armed forces veterans, war widows and their dependants" },
  { code: "vii", label: "Rural, national, Paralympic and Olympic sports training" },
  { code: "viii", label: "Contributions to the PM's National Relief Fund, PM CARES or similar central government funds" },
  { code: "ix", label: "Technology incubators, research and development, and public research institutions" },
  { code: "x", label: "Rural development projects" },
  { code: "xi", label: "Slum area development" },
  { code: "xii", label: "Disaster management, relief, rehabilitation and reconstruction" },
] as const;
export type ScheduleViiCode = (typeof SCHEDULE_VII)[number]["code"];
export const isScheduleViiCode = (v: string): v is ScheduleViiCode => SCHEDULE_VII.some((s) => s.code === v);
export const scheduleViiLabel = (code: string | null | undefined) => SCHEDULE_VII.find((s) => s.code === code)?.label ?? null;

// ---------------- Months (Asia/Kolkata, fixed UTC+5:30) ----------------

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const IST_OFFSET_MS = 330 * 60_000;

/** "2026-11" for the calendar month it is now in India. */
export function currentMonthIst(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);
}

/** A valid "YYYY-MM" between 2000 and the current month in India, or null. */
export function parseMonth(raw: unknown, now: Date = new Date()): string | null {
  if (typeof raw !== "string" || !MONTH.test(raw)) return null;
  if (raw < "2000-01" || raw > currentMonthIst(now)) return null;
  return raw;
}

/** "2026-11" -> the date column value "2026-11-01". */
export const monthToDate = (month: string) => `${month}-01`;
/** A date column value ("2026-11-01") or Date -> "2026-11". */
export const dateToMonth = (d: string | Date) => (typeof d === "string" ? d.slice(0, 7) : d.toISOString().slice(0, 7));

/** Every month from `from` to `to` inclusive, or null when the range is backwards or too long. */
export function monthsBetween(from: string, to: string, max: number = MAX_REPORT_MONTHS): string[] | null {
  if (!MONTH.test(from) || !MONTH.test(to) || from > to) return null;
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  for (;;) {
    const s = `${y}-${String(m).padStart(2, "0")}`;
    out.push(s);
    if (s === to) return out;
    if (out.length >= max) return null;
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export const periodLabel = (from: string, to: string) => (from === to ? monthLabel(from) : `${monthLabel(from)} to ${monthLabel(to)}`);

// ---------------- Values ----------------

const LIMIT_BY_UNIT: Record<IndicatorUnit, number> = { count: 1e12, inr: 1e13, percent: 100 };

/**
 * Validates a value for its unit and returns it as a plain decimal string for a numeric column.
 * Counts are whole numbers; rupees have at most 2 decimals (paise); percentages are 0 to 100.
 */
export function parseValue(unit: IndicatorUnit, raw: unknown): { value: string } | { error: string } {
  const s = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim().replace(/,/g, "") : "";
  const pattern = unit === "count" ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  if (!pattern.test(s)) return { error: unit === "count" ? "Enter a whole number, 0 or more." : "Enter a number, 0 or more, with at most 2 decimals." };
  const n = Number(s);
  if (!Number.isFinite(n) || n > LIMIT_BY_UNIT[unit]) return { error: unit === "percent" ? "A percentage must be between 0 and 100." : "That number is too large." };
  return { value: unit === "count" ? String(Math.trunc(n)) : n.toFixed(2) };
}

/** Indian digit grouping: 1234567 -> "12,34,567". */
export function groupIndian(n: number, decimals = 0): string {
  const [int, frac] = Math.abs(n).toFixed(decimals).split(".") as [string, string | undefined];
  const last3 = int.slice(-3), rest = int.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
  return `${n < 0 ? "-" : ""}${grouped}${frac && Number(frac) !== 0 ? `.${frac}` : ""}`;
}

export function formatValue(unit: IndicatorUnit, value: number | null): string {
  if (value === null) return "Not recorded";
  if (unit === "inr") return `₹${groupIndian(value, 2)}`;
  if (unit === "percent") return `${Number(value.toFixed(2))}%`;
  return groupIndian(value);
}

// ---------------- Summaries ----------------

export interface IndicatorFacts {
  id: string; name: string; kind: IndicatorKind; unit: IndicatorUnit;
  target: number | null; measurementMethod: string | null;
}
export interface ResultFacts { indicatorId: string; month: string; value: number; sourceLabel: string; reviewed: boolean }

export interface IndicatorSummary extends IndicatorFacts {
  series: { month: string; value: number | null }[];
  /** Sum over the period for counts and rupees; the latest month's value for percentages; null when nothing reviewed was recorded. */
  total: number | null;
  latestMonth: string | null;
  monthsRecorded: number;
  monthsInPeriod: number;
  /** total as a share of target, 0 to any size; null without a target or a total. */
  progressPercent: number | null;
  sources: string[];
}

/** Only reviewed results count. Missing months stay null ("Not recorded"), never zero. */
export function summarizeIndicator(ind: IndicatorFacts, results: readonly ResultFacts[], months: readonly string[]): IndicatorSummary {
  const byMonth = new Map(results.filter((r) => r.indicatorId === ind.id && r.reviewed).map((r) => [r.month, r] as const));
  const series = months.map((month) => ({ month, value: byMonth.get(month)?.value ?? null }));
  const recorded = series.filter((s): s is { month: string; value: number } => s.value !== null);
  const latest = recorded.at(-1) ?? null;
  const total = !recorded.length ? null : ind.unit === "percent" ? latest!.value : Math.round(recorded.reduce((n, s) => n + s.value, 0) * 100) / 100;
  return {
    ...ind, series, total, latestMonth: latest?.month ?? null, monthsRecorded: recorded.length, monthsInPeriod: months.length,
    progressPercent: ind.target && total !== null ? Math.round((total / ind.target) * 1000) / 10 : null,
    sources: [...new Set(recorded.map((s) => byMonth.get(s.month)!.sourceLabel))],
  };
}

/** A short, factual paragraph about one programme, built only from the numbers. */
export function programmeStory(organizationName: string, programmeName: string, summaries: readonly IndicatorSummary[], from: string, to: string): string[] {
  const period = periodLabel(from, to);
  if (!summaries.length) return [`No indicators have been set up for ${programmeName} yet.`];
  const recorded = summaries.filter((s) => s.total !== null);
  if (!recorded.length) return [`No reviewed results were recorded for ${programmeName} in ${period}.`];
  const out: string[] = [];
  const line = (s: IndicatorSummary) => {
    const value = formatValue(s.unit, s.total);
    const partial = s.monthsRecorded < s.monthsInPeriod ? ` (recorded for ${s.monthsRecorded} of ${s.monthsInPeriod} months)` : "";
    const target = s.progressPercent !== null ? `, ${s.progressPercent}% of the target of ${formatValue(s.unit, s.target)}` : "";
    if (s.unit === "percent") return `${s.name}: ${value} in ${monthLabel(s.latestMonth!)}${target}${s.kind === "outcome" && s.measurementMethod ? `, measured by ${s.measurementMethod}` : ""}${partial}.`;
    return `${s.name}: ${value} in total${target}${s.kind === "outcome" && s.measurementMethod ? `, measured by ${s.measurementMethod}` : ""}${partial}.`;
  };
  for (const kind of INDICATOR_KINDS) for (const s of recorded.filter((x) => x.kind === kind)) out.push(line(s));
  for (const s of summaries.filter((x) => x.total === null)) out.push(`${s.name}: not recorded for ${period}.`);
  out.unshift(`In ${period}, ${organizationName} reported these results for ${programmeName}.`);
  return out;
}

// ---------------- Report snapshot (frozen when a report is requested; the worker renders only this) ----------------

export interface ProgrammeFacts { id: string; name: string; description: string | null; csrArea: string | null }
export interface ProgrammeSummary extends ProgrammeFacts { csrAreaLabel: string | null; indicators: IndicatorSummary[]; story: string[] }

export interface ImpactSnapshot {
  version: 1;
  kind: "impact" | "donor";
  template: "general" | "csr";
  organizationName: string;
  csr1RegistrationNo: string | null;
  from: string; to: string; months: string[];
  programmes: ProgrammeSummary[];
  funder: { name: string; amountSanctioned: number | null; amountUtilised: number | null } | null;
  generatedAt: string;
}

export function summarizeProgrammes(
  organizationName: string,
  programmes: readonly ProgrammeFacts[],
  indicators: readonly (IndicatorFacts & { programId: string })[],
  results: readonly ResultFacts[],
  months: readonly string[],
): ProgrammeSummary[] {
  const from = months[0]!, to = months.at(-1)!;
  return programmes.map((p) => {
    const sums = indicators.filter((i) => i.programId === p.id).map(({ programId: _p, ...i }) => summarizeIndicator(i, results, months));
    return { ...p, csrAreaLabel: scheduleViiLabel(p.csrArea), indicators: sums, story: programmeStory(organizationName, p.name, sums, from, to) };
  });
}
