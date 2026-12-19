"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { AppShell, Message, PageHead, PlanLocked, useGuard, type Me } from "../../lib/ui";
import { hasFeature } from "@sector/shared/plans";
import type { Asset } from "../../lib/content";
import { CHANNELS, addMonths, formatDate, readSlot, starterSlots, type CalendarSlot } from "../../lib/calendar";
import { ChannelIcon, Chevron, StatusIcon } from "./icons";
import { MonthGrid } from "./month";
import { DaySheet } from "./sheet";
import { EMPTY_DAY, type Day, type Form, type Item, type Plan } from "./types";
import "./calendar.css";

type Suggest = "off" | "weekly" | "full" | "three";
const SUGGEST: [Suggest, string][] = [["off", "None"], ["weekly", "1 a week"], ["full", "3 a week"], ["three", "3 months"]];
const FOUR_WEEKS = 12; // the planner's slots in four weeks (apps/api/src/lib/calendar-plan.ts)
const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function byDate(items: Item[], slots: CalendarSlot[]): Map<string, Day> {
  const days = new Map<string, Day>();
  const on = (date: string) => {
    const day = days.get(date) ?? { items: [], slots: [] };
    days.set(date, day);
    return day;
  };
  for (const item of items) on(item.date).items.push(item);
  // A suggestion disappears once something is planned for that day and channel.
  for (const slot of slots) { const day = on(slot.date); if (!day.items.some((i) => i.channel === slot.channel)) day.slots.push(slot); }
  return days;
}

function Calendar({ me }: { me: Me }) {
  const canWrite = me.role !== "viewer";
  const [today] = useState(todayIst);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [items, setItems] = useState<Item[]>([]), [assets, setAssets] = useState<Asset[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null), [suggest, setSuggest] = useState<Suggest>("full");
  const [selected, setSelected] = useState(today), [month, setMonth] = useState(today.slice(0, 7));
  const [form, setForm] = useState<Form | null>(null), [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null), [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const guard = useGuard(setMessage);

  const slots = useMemo(() => {
    if (!plan || suggest === "off") return [];
    if (suggest === "weekly") return starterSlots(plan.slots);
    return suggest === "full" ? plan.slots.slice(0, FOUR_WEEKS) : plan.slots;
  }, [plan, suggest]);
  const days = useMemo(() => byDate(items, slots), [items, slots]);
  const next = useMemo(() => [...days.keys()].filter((date) => date >= today).sort()[0], [days, today]);

  function show(date: string) { setSelected(date); setMonth(date.slice(0, 7)); }
  // On narrow screens the sheet sits under the grid, so bring it into view after a choice.
  function revealSheet() {
    requestAnimationFrame(() => {
      const box = sheet.current?.getBoundingClientRect();
      if (!box || box.top < window.innerHeight * 0.6) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sheet.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    });
  }

  const load = useCallback(async () => {
    const [nextItems, nextAssets] = await Promise.all([api<Item[]>("/calendar"), api<Asset[]>("/content")]);
    setItems(nextItems); setAssets(nextAssets);
    return nextItems;
  }, []);
  async function start() {
    setState("loading");
    const done = await guard(async () => {
      const [loaded, nextPlan] = await Promise.all([load(), api<Plan>("/calendar/plan")]);
      setPlan(nextPlan);
      const params = new URLSearchParams(window.location.search), asset = params.get("asset"), slot = asset ? readSlot(params) : null;
      const date = slot?.date ?? [...byDate(loaded, nextPlan.slots).keys()].filter((d) => d >= today).sort()[0] ?? today;
      show(date);
      if (asset && canWrite) {
        setForm({ contentAssetId: asset, date, channel: slot?.channel ?? "facebook", objective: slot?.objective ?? "", assignee: me.name });
        setOk(slot ? "Your draft is ready for this day. Check the details and save." : "Pick a day for your draft, then save.");
      }
      return true;
    });
    setState(done ? "ready" : "failed");
    if (done) revealSheetForArrival();
  }
  function revealSheetForArrival() { if (window.location.hash === "#add") revealSheet(); }
  useEffect(() => { void start(); /* Once: the URL only describes the arrival. */ }, []);

  function choose(date: string, from: "pointer" | "keyboard") {
    show(date); setOk(null); setMessage(null);
    if (form) setForm({ ...form, date });
    if (from === "pointer") revealSheet();
  }
  function changeForm(value: Form) {
    setForm(value);
    if (/^20\d\d-\d\d-\d\d$/.test(value.date)) show(value.date); // not while a year is half typed
  }
  function openForm(value: Form, id: string | null) { setForm(value); setEditing(id); setOk(null); setMessage(null); }
  function closeForm() {
    setForm(null); setEditing(null); setMessage(null); setOk(null);
    sheet.current?.focus({ preventScroll: true });
  }
  function changeSuggest(value: Suggest) {
    void guard(async () => {
      if (value === "three" && plan?.months !== 3) setPlan(await api<Plan>("/calendar/plan?months=3"));
      setSuggest(value);
    });
  }
  async function write(action: () => Promise<unknown>, done: string) {
    setBusy(true); setOk(null);
    await guard(async () => {
      await action();
      closeForm(); setOk(done);
      await load();
    });
    setBusy(false);
  }
  const save = () => write(() => api(editing ? `/calendar/${editing}` : "/calendar", { method: editing ? "PATCH" : "POST", body: form! }), "Saved to your calendar. Nothing has been scheduled or published.");

  const monthName = formatDate(`${month}-01`, { month: "long" });
  const inMonth = items.filter((i) => i.date.startsWith(month));
  const count = (status: string) => inMonth.filter((i) => i.status === status).length;
  const summary = inMonth.length === 0 ? `Nothing planned in ${monthName} yet.` : `${[
    `${inMonth.length} planned`,
    count("ready_to_post") > 0 && `${count("ready_to_post")} ready to post`,
    count("draft") > 0 && `${count("draft")} to approve`,
    count("consent_required") > 0 && `${count("consent_required")} waiting for consent`,
  ].filter(Boolean).join(", ")}.`;
  const agenda = [...days].filter(([date]) => date.startsWith(month)).sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, day]) => [
    ...day.items.map((i) => ({ key: i.id, date, title: i.title, channel: i.channel, status: i.status })),
    ...day.slots.map((s) => ({ key: date + s.channel, date, title: s.objective, channel: s.channel, status: "suggested" })),
  ]);

  return <>
    <PageHead title="Content calendar">See what goes out and when. You post approved content yourself; nothing here is scheduled or published for you.</PageHead>
    {state === "failed" && <div className="cal-failed"><Message text={message} /><button type="button" className="btn btn-quiet" onClick={() => void start()}>Load the calendar again</button></div>}
    <div className="cal">
      <div className="cal-desk">
        <div className="cal-board">
          <div className="cal-bar">
            <div><h2 className="cal-month" aria-live="polite">{monthName} <span>{month.slice(0, 4)}</span></h2><p className="small cal-summary">{state === "ready" && summary}</p></div>
            <div className="cal-nav">
              <button type="button" className="btn btn-quiet cal-step" aria-label="Previous month" onClick={() => setMonth(addMonths(`${month}-01`, -1).slice(0, 7))}><Chevron back /></button>
              <button type="button" className="btn btn-quiet" onClick={() => choose(today, "keyboard")}>Today</button>
              <button type="button" className="btn btn-quiet cal-step" aria-label="Next month" onClick={() => setMonth(addMonths(`${month}-01`, 1).slice(0, 7))}><Chevron /></button>
            </div>
          </div>
          <MonthGrid month={month} days={days} selected={selected} today={today} busy={state === "loading"} onSelect={choose} />
          <div className="cal-foot">
            <ul className="cal-legend" aria-label="What the marks mean">
              <li><span className="cal-entry" data-status="suggested" />Suggested</li>
              <li><span className="cal-entry" data-status="draft"><StatusIcon status="draft" /></span>Needs approval</li>
              <li><span className="cal-entry" data-status="ready_to_post"><StatusIcon status="ready_to_post" /></span>Ready to post</li>
              <li><span className="cal-entry" data-status="consent_required"><StatusIcon status="consent_required" /></span>Needs consent</li>
            </ul>
            <p className="small">Dates are in Indian time.</p>
          </div>
        </div>
        {state === "loading" && <div className="cal-sheet" aria-hidden="true"><div className="cal-leaf" /><div className="cal-sheet-body"><div className="skeleton-rows"><span /><span /><span /></div></div></div>}
        {state === "ready" && <DaySheet date={selected} today={today} isNext={selected === next} day={days.get(selected) ?? EMPTY_DAY} canWrite={canWrite} assets={assets}
          form={form} editing={editing !== null} busy={busy} message={message} ok={ok} sheetRef={sheet}
          onForm={changeForm} onCancel={closeForm} onSave={() => void save()}
          onPlan={(slot) => openForm({ contentAssetId: "", date: selected, channel: slot?.channel ?? "facebook", objective: slot?.objective ?? "", assignee: me.name }, null)}
          onEdit={(i) => openForm({ contentAssetId: i.contentAssetId, date: i.date, channel: i.channel, objective: i.objective, assignee: i.assignee }, i.id)}
          onRemove={(i) => void write(() => api(`/calendar/${i.id}`, { method: "DELETE" }), "Removed from your calendar. The draft is still saved.")} />}
      </div>
      {agenda.length > 0 && <section className="cal-agenda" aria-labelledby="cal-agenda-title">
        <h2 className="section-heading" id="cal-agenda-title">{monthName} at a glance</h2>
        <ul>{agenda.map((entry) => <li key={entry.key}><button type="button" onClick={() => { choose(entry.date, "keyboard"); requestAnimationFrame(() => sheet.current?.scrollIntoView({ block: "start" })); }}>
          <span className="cal-agenda-day"><b>{Number(entry.date.slice(8))}</b>{formatDate(entry.date, { weekday: "short" })}</span>
          <span className="cal-agenda-main"><span>{entry.title}</span><span className="small">{CHANNELS[entry.channel as keyof typeof CHANNELS] ?? entry.channel}{entry.status === "suggested" && ", suggested"}</span></span>
          <span className="cal-entry" data-status={entry.status}>{entry.status === "suggested" ? <ChannelIcon channel={entry.channel} /> : <StatusIcon status={entry.status} />}</span>
        </button></li>)}</ul>
      </section>}
      {plan && <section className="cal-suggest" id="suggested" aria-labelledby="cal-suggest-title">
        <div>
          <h2 className="section-heading" id="cal-suggest-title">How many suggestions would you like?</h2>
          <p className="muted">Each one says what to write about and which real facts to bring. They are ideas, not saved posts.</p>
          {!plan.threeMonth.unlocked && <p className="small">Three months opens after you export {plan.threeMonth.exported + plan.threeMonth.needed} pieces of content. You have exported {plan.threeMonth.exported}.</p>}
        </div>
        <div className="segmented-control" role="group" aria-labelledby="cal-suggest-title">{SUGGEST.map(([value, label]) => <button type="button" key={value} aria-pressed={suggest === value} disabled={value === "three" && !plan.threeMonth.unlocked} onClick={() => changeSuggest(value)}>{label}</button>)}</div>
      </section>}
    </div>
  </>;
}
export default function CalendarPage() { return <AppShell>{(me) => hasFeature(me.plan, "content") ? <Calendar me={me} /> : <PlanLocked feature="content" title="Content calendar" />}</AppShell>; }
