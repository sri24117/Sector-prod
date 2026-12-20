"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { CHANNELS, formatDate, relativeDay, slotDesignHref, slotDraftHref, type CalendarSlot } from "../../lib/calendar";
import type { Asset } from "../../lib/content";
import { Field, Message } from "../../lib/ui";
import { ChannelIcon, StatusIcon } from "./icons";
import type { Day, Form, Item } from "./types";

const STATUS: Record<string, { label: string; tone?: "success" | "attention"; action: string }> = {
  draft: { label: "Draft, needs approval", action: "Review this draft" },
  ready_to_post: { label: "Ready for you to post", tone: "success", action: "Open to download and post" },
  consent_required: { label: "Blocked until consent is recorded", tone: "attention", action: "Open the draft" },
};
const channelName = (key: string) => CHANNELS[key as keyof typeof CHANNELS] ?? key;

/** One day, styled as a leaf from a tear-off calendar. Planning, editing and removing all happen here. */
export function DaySheet({ date, today, isNext, day, canWrite, canDesign, assets, form, editing, busy, message, ok, sheetRef, onForm, onSave, onCancel, onPlan, onEdit, onRemove }: {
  date: string; today: string; isNext: boolean; day: Day; canWrite: boolean; canDesign: boolean; assets: Asset[];
  form: Form | null; editing: boolean; busy: boolean; message: string | null; ok: string | null; sheetRef: RefObject<HTMLElement | null>;
  onForm: (form: Form) => void; onSave: () => void; onCancel: () => void;
  onPlan: (slot?: CalendarSlot) => void; onEdit: (item: Item) => void; onRemove: (item: Item) => void;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const firstField = useRef<HTMLSelectElement>(null);
  const formOpen = form !== null;
  const relative = relativeDay(date, today);
  useEffect(() => { setRemoving(null); }, [date]);
  useEffect(() => {
    if (!formOpen) return;
    // The draft can't be changed while editing, so start at the date instead.
    const field = firstField.current;
    (field?.disabled ? field.form?.querySelector("input") : field)?.focus({ preventScroll: true });
  }, [formOpen]);

  return <section className="cal-sheet" id="add" ref={sheetRef} tabIndex={-1} aria-labelledby="cal-sheet-date">
    <header className="cal-leaf">
      <h2 id="cal-sheet-date" key={date}>
        <span className="cal-leaf-weekday">{formatDate(date, { weekday: "long" })}</span>{" "}
        <span className="cal-leaf-num">{Number(date.slice(8))}</span>{" "}
        <span className="cal-leaf-month">{formatDate(date, { month: "long", year: "numeric" })}</span>
      </h2>
      <p className="cal-leaf-when">{isNext ? `Next up, ${relative.toLowerCase()}` : relative}</p>
    </header>
    <div className="cal-sheet-body">
      <Message text={message} /><Message text={ok} tone="ok" />
      {form ? <form onSubmit={(e) => { e.preventDefault(); onSave(); }}>
        <h3 className="cal-sheet-title">{editing ? "Edit this post" : "Plan a post"}</h3>
        <p className="small">To change the date, pick another day on the calendar.</p>
        <Field label="Content draft"><select ref={firstField} className="input" disabled={editing} value={form.contentAssetId} required onChange={(e) => onForm({ ...form, contentAssetId: e.target.value })}><option value="">Choose a draft</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>
        <div className="cal-form-pair">
          <Field label="Posting date"><input className="input" type="date" value={form.date} required onChange={(e) => onForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Channel"><select className="input" value={form.channel} onChange={(e) => onForm({ ...form, channel: e.target.value })}>{Object.entries(CHANNELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        </div>
        <Field label="Purpose" hint="For example: explain a programme result, or invite volunteers."><input className="input" value={form.objective} minLength={3} maxLength={300} required onChange={(e) => onForm({ ...form, objective: e.target.value })} /></Field>
        <Field label="Responsible person"><input className="input" value={form.assignee} maxLength={120} required onChange={(e) => onForm({ ...form, assignee: e.target.value })} /></Field>
        <div className="actions"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save to calendar"}</button><button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button></div>
      </form> : <>
        {day.items.map((item, index) => {
          const status = STATUS[item.status] ?? { label: item.status, action: "Open the draft" };
          return <article className="cal-post" key={item.id}>
            <p className="cal-channel"><ChannelIcon channel={item.channel} />{channelName(item.channel)}</p>
            <h3 className="cal-sheet-title">{item.title}</h3>
            <p>{item.objective}</p>
            <p className="small">Responsible: {item.assignee}</p>
            <p className="cal-status" data-tone={status.tone}><StatusIcon status={item.status} />{status.label}</p>
            <div className="actions"><Link className={index === 0 && day.slots.length === 0 ? "btn" : "btn btn-quiet"} href={item.designId ? `/media?design=${encodeURIComponent(item.designId)}` : "/content#drafts"}>{item.designId ? "Open the design" : status.action}</Link></div>
            {canWrite && (removing === item.id
              ? <div className="cal-confirm" role="group" aria-label={`Remove ${item.title}`}>
                <p>Remove this from the calendar? Your draft stays saved.</p>
                <div className="actions"><button type="button" className="btn btn-quiet btn-sm" autoFocus disabled={busy} onClick={() => onRemove(item)}>Remove</button><button type="button" className="btn-link" onClick={() => setRemoving(null)}>Keep it</button></div>
              </div>
              : <div className="cal-post-tools"><button type="button" className="btn-link" onClick={() => onEdit(item)}>Edit plan</button><button type="button" className="btn-link" onClick={() => setRemoving(item.id)}>Remove</button></div>)}
          </article>;
        })}
        {day.slots.map((slot) => <article className="cal-post" key={slot.channel}>
          <p className="cal-channel"><ChannelIcon channel={slot.channel} />Suggested for {channelName(slot.channel)}</p>
          <h3 className="cal-sheet-title">{slot.objective}</h3>
          <p>{slot.hint}</p>
          {canWrite && <>
            <div className="actions">{assets.length > 0
              ? <><button type="button" className="btn" onClick={() => onPlan(slot)}>Plan this post</button><Link className="btn-link" href={slotDraftHref(slot)}>Write a new draft</Link></>
              : <Link className="btn" href={slotDraftHref(slot)}>Write this post</Link>}{canDesign && <Link className="btn-link" href={slotDesignHref(slot)}>Make a design</Link>}</div>
            <p className="small">A new draft uses one of your monthly pieces. Looking at suggestions uses none.</p>
          </>}
        </article>)}
        {day.items.length + day.slots.length === 0 && <div className="cal-post">
          <h3 className="cal-sheet-title">Nothing planned</h3>
          <p>{canWrite ? "Use a saved draft for this day, or choose a dashed suggestion on the calendar." : "Choose a day with a post on it to see the details."}</p>
        </div>}
        {canWrite && day.slots.length === 0 && <div className="cal-add">{assets.length > 0
          ? <button type="button" className="btn btn-quiet" onClick={() => onPlan()}>{day.items.length > 0 ? "Plan another post" : "Plan a post on this day"}</button>
          : <Link className="btn btn-quiet" href="/content#generate">Write your first draft</Link>}{canDesign && <Link className="btn-link" href={`/media?date=${date}`}>Make a poster, carousel or reel</Link>}</div>}
      </>}
    </div>
  </section>;
}
