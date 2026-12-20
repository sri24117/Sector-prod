"use client";
import { useState } from "react";
import { FORMATS, type DesignFormat } from "@sector/shared/studio";
import { api } from "../../lib/api";
import { CHANNELS } from "../../lib/calendar";
import { Field, Message, useGuard, type Me } from "../../lib/ui";
import { PicturePicker } from "./preview";
import { splitLines, splitNames, type Studio } from "./studio";

const ABOUT: Record<DesignFormat, string> = { poster: "One picture for a single message", carousel: "2 to 8 slides people swipe through", reel: "A short silent video, up to 17 seconds" };
export interface Start { date: string; channel: string; topic: string; hint: string }

/** The brief: what to share, the facts behind it, who is in it, and when it goes out. */
export function NewDesign({ me, studio, start, onCreated, onCancel }: { me: Me; studio: Studio; start: Start; onCreated: (id: string, note: string) => Promise<void>; onCancel: () => void }) {
  const [format, setFormat] = useState<DesignFormat>("poster"), [message, setMessage] = useState(start.topic), [facts, setFacts] = useState("");
  const [people, setPeople] = useState(""), [noPeople, setNoPeople] = useState(false), [photoIds, setPhotoIds] = useState<string[]>([]);
  const [date, setDate] = useState(start.date), [channel, setChannel] = useState(start.channel);
  const [busy, setBusy] = useState<"ai" | "blank" | null>(null), [problem, setProblem] = useState<string | null>(null);
  const guard = useGuard(setProblem);
  const full = studio.posts.used >= studio.posts.allowance, most = FORMATS[format].maxSlides;

  async function create(mode: "ai" | "blank") {
    setBusy(mode);
    await guard(async () => {
      const names = splitNames(people);
      const made = await api<{ id: string; assetId: string; title: string }>("/studio/designs", { method: "POST", body: { format, mode, message, facts: splitLines(facts), people: names, noPeople: !names.length && noPeople, photoIds: photoIds.slice(0, most) } });
      let note = "Your draft is ready. Check it, change anything you like, then approve it.";
      if (date) {
        // The draft is already saved, so a calendar problem must not look like a lost design.
        try { await api("/calendar", { method: "POST", body: { contentAssetId: made.assetId, date, channel, objective: message.slice(0, 300), assignee: me.name } }); note = "Your draft is ready and on the calendar. Check it, then approve it."; }
        catch { note = "Your draft is saved, but it could not be added to the calendar. Add it below."; }
      }
      await onCreated(made.id, note);
    });
    setBusy(null);
  }

  return <form className="content-sheet ds-brief" onSubmit={(e) => { e.preventDefault(); void create(studio.ai.writing ? "ai" : "blank"); }}>
    <h2>What would you like to share?</h2>
    {start.hint && <p className="context-note">{start.hint}</p>}
    <fieldset className="ds-formats"><legend className="field-label">Format</legend>{(Object.keys(FORMATS) as DesignFormat[]).map((key) => <label key={key} className="ds-format">
      <input type="radio" name="format" checked={format === key} onChange={() => setFormat(key)} /><span><strong>{FORMATS[key].label}</strong><span className="small">{ABOUT[key]}</span></span>
    </label>)}</fieldset>
    <Field label="Your message" hint="Write it the way you would tell a colleague, in the language you post in."><textarea className="input" rows={3} required minLength={3} maxLength={600} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Our evening reading room opens in Warangal. We want families to visit." /></Field>
    <Field label="Facts to use" hint="One per line. The AI uses only these, so include dates, places and numbers."><textarea className="input" rows={4} value={facts} onChange={(e) => setFacts(e.target.value)} placeholder={"Opens 5 January, 5 pm to 8 pm\n120 children joined the pilot (register, November)"} /></Field>
    <Field label="People named in this post" hint="Full names, separated by commas. Names are hidden from the AI."><input className="input" value={people} onChange={(e) => setPeople(e.target.value)} /></Field>
    {!people.trim() && <label className="checkbox-row"><input type="checkbox" required checked={noPeople} onChange={(e) => setNoPeople(e.target.checked)} />Nobody is named or can be identified in the words.</label>}
    <div className="field"><span className="field-label">Photos</span><span className="field-hint">{most === 1 ? "Choose one, or none." : `Choose up to ${most}, in the order they should appear.`} Photos stay in SEctOr and are never sent to the AI.</span>
      <PicturePicker legend="Photos for this design" files={studio.files} chosen={photoIds} onToggle={(id) => setPhotoIds((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : most === 1 ? [id] : [...ids, id].slice(0, most))} /></div>
    <div className="ds-pair">
      <Field label="Posting date (optional)"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Channel"><select className="input" value={channel} disabled={!date} onChange={(e) => setChannel(e.target.value)}>{Object.entries(CHANNELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
    </div>
    <Message text={problem ?? (full ? "You've used this month's posts. They reset on your billing date." : null)} />
    {!studio.ai.writing && <p className="small">AI drafting is not set up yet, so you&apos;ll start with a blank design.</p>}
    <div className="actions"><button className="btn" disabled={!!busy || full}>{busy === "ai" ? "Drafting. This can take a minute…" : busy ? "Saving…" : studio.ai.writing ? `Draft my ${FORMATS[format].label.toLowerCase()}` : "Start a blank design"}</button>
      {studio.ai.writing && <button type="button" className="btn btn-quiet" disabled={!!busy || full} onClick={(e) => { if (e.currentTarget.form!.reportValidity()) void create("blank"); }}>Start blank</button>}
      <button type="button" className="btn-link" onClick={onCancel}>Cancel</button></div>
    <p className="small">Each design uses one of this month&apos;s posts ({studio.posts.used} of {studio.posts.allowance} used). Edits do not use another.</p>
  </form>;
}
