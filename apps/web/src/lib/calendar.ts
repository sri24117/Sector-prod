export const CHANNELS = { facebook: "Facebook", instagram: "Instagram", email: "Email", website: "Website", linkedin: "LinkedIn" };
export interface CalendarSlot { date: string; channel: string; objective: string; hint: string }

// Dates come from the existing planner. Prompts make no claims about an organization.
const STARTER_THEMES = [
  { objective: "Donor impact story", hint: "Bring one documented outcome, its reporting period and source. Explain what support made possible and thank supporters. Use aggregate facts unless you have consent to identify someone." },
  { objective: "Program milestone or ground update", hint: "Bring a recent milestone, its date, location and a source your team can check. Explain what changed and what happens next." },
  { objective: "Beneficiary voice", hint: "Bring the person's own approved words and an active story or quote consent record. List anyone identified under People featured. If consent is missing, use an anonymous program update instead." },
  { objective: "80G donation information", hint: "Have your team check the organization's current 80G documentation before making any tax claim. Bring the donation link and receipt contact. If eligibility is unconfirmed, write a general support reminder without promising a deduction." },
] as const;

export function starterSlots(slots: readonly CalendarSlot[]): CalendarSlot[] {
  return STARTER_THEMES.flatMap((theme, week) => {
    const slot = slots[week * 3];
    return slot ? [{ ...slot, ...theme }] : [];
  });
}

export function slotParams(slot: CalendarSlot): URLSearchParams {
  return new URLSearchParams({ date: slot.date, channel: slot.channel, topic: slot.objective, hint: slot.hint });
}

// URL data is a convenience. Draft ownership and writes remain checked by the API.
export function readSlot(params: URLSearchParams): CalendarSlot | null {
  const date = params.get("date") ?? "", channel = params.get("channel") ?? "";
  const objective = params.get("topic")?.trim() ?? "", hint = params.get("hint") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Object.hasOwn(CHANNELS, channel)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  if (objective.length < 3 || objective.length > 300 || hint.length > 2000) return null;
  return { date, channel, objective, hint };
}

export function slotDraftHref(slot: CalendarSlot): string {
  return `/content?${slotParams(slot)}#generate`;
}

/** Opens the Design studio with this day, channel and idea filled in. */
export function slotDesignHref(slot: CalendarSlot): string {
  return `/media?${slotParams(slot)}`;
}

export function slotCalendarHref(slot: CalendarSlot, assetId: string): string {
  const params = slotParams(slot);
  params.set("asset", assetId);
  return `/calendar?${params}#add`;
}

// Calendar-date arithmetic on YYYY-MM-DD strings, in UTC, so the viewer's time zone never moves a day.
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const d = utc(date); d.setUTCDate(d.getUTCDate() + days); return iso(d);
}

/** The same day in another month, or that month's last day when it is shorter. */
export function addMonths(date: string, months: number): string {
  const d = utc(date), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); return iso(d);
}

/** 0 for Monday to 6 for Sunday. */
export function weekdayIndex(date: string): number { return (utc(date).getUTCDay() + 6) % 7; }

/** Full Monday-to-Sunday weeks covering a YYYY-MM month, including the neighbouring days. */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`, start = addDays(first, -weekdayIndex(first)), end = addMonths(first, 1);
  const weeks: string[][] = [];
  for (let day = start; day < end; day = addDays(day, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
  return weeks;
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return utc(date).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });
}

/** "Today", "Tomorrow", "In 3 days", "2 days ago". */
export function relativeDay(date: string, today: string): string {
  const days = Math.round((utc(date).getTime() - utc(today).getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}
