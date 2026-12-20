import type { CalendarSlot } from "../../lib/calendar";

export type Item = { id: string; contentAssetId: string; title: string; date: string; channel: string; objective: string; assignee: string; status: string; designId?: string | null };
export type Plan = { months: 1 | 3; slots: CalendarSlot[]; threeMonth: { unlocked: boolean; exported: number; needed: number } };
export type Form = { contentAssetId: string; date: string; channel: string; objective: string; assignee: string };
export type Day = { items: Item[]; slots: CalendarSlot[] };
export const EMPTY_DAY: Day = { items: [], slots: [] };
