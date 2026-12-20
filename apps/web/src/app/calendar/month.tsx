"use client";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { CHANNELS, addDays, addMonths, formatDate, monthWeeks, weekdayIndex } from "../../lib/calendar";
import { ChannelIcon, StatusIcon } from "./icons";
import { EMPTY_DAY, type Day } from "./types";

const VISIBLE = 2;
const channelName = (key: string) => CHANNELS[key as keyof typeof CHANNELS] ?? key;

/** The month as a keyboard-navigable grid: saved posts are solid, suggestions are pencilled in. */
export function MonthGrid({ month, days, selected, today, busy, onSelect }: {
  month: string; days: ReadonlyMap<string, Day>; selected: string; today: string; busy: boolean;
  onSelect: (date: string, from: "pointer" | "keyboard") => void;
}) {
  const grid = useRef<HTMLDivElement>(null), moveFocus = useRef(false);
  const weeks = monthWeeks(month);
  const tabStop = weeks.flat().includes(selected) ? selected : `${month}-01`;
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${selected}"]`)?.focus();
  }, [selected]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const from = (e.target as HTMLElement).dataset.date;
    if (!from || e.altKey || e.ctrlKey || e.metaKey) return;
    const steps: Record<string, () => string> = {
      ArrowLeft: () => addDays(from, -1), ArrowRight: () => addDays(from, 1), ArrowUp: () => addDays(from, -7), ArrowDown: () => addDays(from, 7),
      Home: () => addDays(from, -weekdayIndex(from)), End: () => addDays(from, 6 - weekdayIndex(from)),
      PageUp: () => addMonths(from, -1), PageDown: () => addMonths(from, 1),
    };
    const to = steps[e.key]?.();
    if (!to) return;
    e.preventDefault();
    if (to === selected) { grid.current?.querySelector<HTMLButtonElement>(`[data-date="${to}"]`)?.focus(); return; }
    moveFocus.current = true;
    onSelect(to, "keyboard");
  }

  return <div className="cal-grid" role="grid" aria-label={formatDate(`${month}-01`, { month: "long", year: "numeric" })} aria-busy={busy} ref={grid} onKeyDown={onKeyDown}>
    <div className="cal-week cal-weekdays" role="row">{weeks[0]!.map((d) => <span key={d} role="columnheader" aria-label={formatDate(d, { weekday: "long" })}>{formatDate(d, { weekday: "short" })}</span>)}</div>
    {weeks.map((week) => <div className="cal-week" role="row" key={week[0]}>{week.map((date) => {
      const { items, slots } = days.get(date) ?? EMPTY_DAY;
      const entries = [
        ...items.map((i) => ({ key: i.id, text: i.title, channel: i.channel, status: i.status })),
        ...slots.map((s) => ({ key: s.channel, text: s.objective, channel: s.channel, status: "suggested" })),
      ];
      const label = [formatDate(date, { weekday: "long", day: "numeric", month: "long" }), date === today && "today",
        items.length > 0 && `${items.length} planned`, slots.length > 0 && `${slots.length} suggested`].filter(Boolean).join(", ");
      return <div className="cal-cell" role="gridcell" aria-selected={date === selected} key={date}>
        <button type="button" className="cal-day" data-date={date} data-outside={!date.startsWith(month) || undefined} data-past={date < today || undefined}
          aria-label={label} aria-current={date === today ? "date" : undefined} tabIndex={date === tabStop ? 0 : -1} onClick={() => onSelect(date, "pointer")}>
          <span className="cal-num">{Number(date.slice(8))}</span>
          <span className="cal-entries">
            {entries.slice(0, VISIBLE).map((entry) => <span className="cal-entry" data-status={entry.status} key={entry.key} title={`${channelName(entry.channel)}: ${entry.text}`}>
              {entry.status === "suggested" ? <ChannelIcon channel={entry.channel} /> : <StatusIcon status={entry.status} />}
              <span className="cal-entry-text">{entry.text}</span>
            </span>)}
            {entries.length > VISIBLE && <span className="cal-more">{entries.length - VISIBLE} more</span>}
          </span>
        </button>
      </div>;
    })}</div>)}
  </div>;
}
