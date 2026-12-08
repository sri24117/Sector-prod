"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { AppShell, Field, Message, PageHead, PlanLocked, Section, useGuard, type Me } from "../../lib/ui";
import { hasFeature } from "@sector/shared/plans";
import type { Asset } from "../../lib/content";
import { CHANNELS, readSlot, slotDraftHref, starterSlots, type CalendarSlot as Slot } from "../../lib/calendar";

type Item = { id: string; contentAssetId: string; title: string; date: string; channel: string; objective: string; assignee: string; status: string };
type Plan = { months: 1 | 3; slots: Slot[]; threeMonth: { unlocked: boolean; exported: number; needed: number } };
const slotDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const STATUS: Record<string, string> = { draft: "Draft — needs approval", ready_to_post: "Ready to post manually", consent_required: "Blocked — consent required" };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function Calendar({ me }: { me: Me }) {
  const router = useRouter();
  const canWrite = me.role !== "viewer";
  const [items, setItems] = useState<Item[]>([]), [assets, setAssets] = useState<Asset[]>([]);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [message, setMessage] = useState<string | null>(null), [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ contentAssetId: "", date: today(), channel: "facebook", objective: "", assignee: me.name });
  const guard = useGuard(setMessage);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [starter, setStarter] = useState(false);
  const showPlan = (months: 1 | 3) => guard(async () => { setOk(null); setPlan(await api<Plan>(`/calendar/plan?months=${months}`)); });
  const applySlot = (s: Slot) => { setEditing(null); setForm((f) => ({ ...f, date: s.date, channel: s.channel, objective: s.objective })); setMonth(s.date.slice(0, 7)); };
  function chooseSlot(s: Slot) {
    // With no draft yet, carry the selected slot through the drafting URL.
    if (assets.length === 0) {
      router.push(slotDraftHref(s)); return;
    }
    applySlot(s); setOk(`Slot chosen: ${slotDay(s.date)}. Pick the draft below, then save.`);
    document.getElementById("add")?.scrollIntoView({ behavior: "smooth" });
  }
  const load = useCallback(async () => {
    const [nextItems, nextAssets] = await Promise.all([api<Item[]>("/calendar"), api<Asset[]>("/content")]);
    setItems(nextItems); setAssets(nextAssets);
  }, []);
  useEffect(() => { void guard(async () => {
    await load(); setPlan(await api<Plan>("/calendar/plan"));
    const params = new URLSearchParams(window.location.search), selected = params.get("asset");
    if (selected) {
      setForm((f) => ({ ...f, contentAssetId: selected }));
      const s = readSlot(params);
      if (s) { applySlot(s); setOk(`Your draft is ready for the slot on ${slotDay(s.date)}. Check the details and save.`); }
    }
  }); /* Initial load is intentionally performed once. */ }, []);
  function save() { return guard(async () => {
    setBusy(true); setOk(null);
    try {
      await api(editing ? `/calendar/${editing}` : "/calendar", { method: editing ? "PATCH" : "POST", body: form });
      setMonth(form.date.slice(0, 7)); setEditing(null); setOk("Calendar saved. Nothing has been scheduled or published."); await load();
    } finally { setBusy(false); }
  }); }
  const monthItems = items.filter((i) => i.date.startsWith(month));
  return <>
    <PageHead title="Content calendar">Plan your NGO’s communications, assign responsibility, and post approved content manually. Dates use Asia/Kolkata.</PageHead>
    <Message text={message} /><Message text={ok} tone="ok" />
    <div className="workspace-stats" aria-label="Calendar overview">
      <div><span className="small">Planned this month</span><strong>{monthItems.length}</strong></div>
      <div><span className="small">Ready to post manually</span><strong>{monthItems.filter((i) => i.status === "ready_to_post").length}</strong></div>
      <div><span className="small">Awaiting consent</span><strong>{monthItems.filter((i) => i.status === "consent_required").length}</strong></div>
    </div>
    {plan && <Section title="A month of meaningful updates" id="starter">
      <div className="starter-intro"><div className="stack-2"><p className="prose">Four weeks. Four useful stories. Start with a simple plan, then bring the facts that make it yours.</p><p className="small">Previewing costs no content allowance. Save each draft and calendar entry when you are ready.</p></div><button type="button" className="btn" aria-expanded={starter} aria-controls="starter-weeks" onClick={() => setStarter((value) => !value)}>{starter ? "Hide starter plan" : "Generate starter plan"}</button></div>
      {starter && <ol className="starter-weeks" id="starter-weeks">{starterSlots(plan.slots).map((s, week) => <li key={s.date} className="starter-week">
        <div className="card-head"><span className="status-badge">Week {week + 1}</span><span className="small">{slotDay(s.date)}</span></div>
        <h3 className="finding-title">{s.objective}</h3><p className="small">{s.hint}</p>
        {canWrite && <Link className="btn-link" href={slotDraftHref(s)}>Write this post <span aria-hidden="true">↗</span></Link>}
      </li>)}</ol>}
    </Section>}
    <div style={{ marginBottom: "var(--s-6)" }}><Field label="Month"><input className="input" style={{ maxWidth: 240 }} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field></div>
    <Section title="Your plan" id="plan">
      {monthItems.length === 0 ? <p className="muted">No content planned for this month. Create a draft, then choose its date and purpose.</p> : <ul className="rows">{monthItems.map((i) => <li key={i.id} style={{ alignItems: "start", flexWrap: "wrap" }}>
        <div className="row-main stack-2"><p className="finding-title">{i.title}</p><p>{i.date} · {CHANNELS[i.channel as keyof typeof CHANNELS] ?? i.channel}</p><p className="small">{i.objective} · Responsible: {i.assignee}</p><p className="status-badge" data-tone={i.status === "ready_to_post" ? "success" : i.status === "consent_required" ? "attention" : undefined}>{STATUS[i.status] ?? i.status}</p><Link href="/content#drafts">Open content to review or download</Link></div>
        {canWrite && <div className="actions" style={{ marginTop: 0 }}><button className="btn-link" onClick={() => { setEditing(i.id); setForm({ contentAssetId: i.contentAssetId, date: i.date, channel: i.channel, objective: i.objective, assignee: i.assignee }); }}>Edit plan</button><button className="btn-link" disabled={busy} onClick={() => { if (window.confirm("Remove this calendar entry? Your content draft will stay saved.")) void guard(async () => { await api(`/calendar/${i.id}`, { method: "DELETE" }); await load(); }); }}>Remove</button></div>}
      </li>)}</ul>}
    </Section>
    {plan && <Section title={plan.months === 3 ? "Suggested three-month plan" : "Suggested plan for the next four weeks"} id="suggested">
      <p className="muted">A starting point, not finished posts: each slot says what kind of post to write and what real facts to bring. Nothing here is saved, scheduled or published until you plan a post. Each draft you write uses one of your monthly pieces.</p>
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn btn-quiet" disabled={plan.months === 1} onClick={() => void showPlan(1)}>Next four weeks</button>
        <button className="btn btn-quiet" disabled={plan.months === 3 || !plan.threeMonth.unlocked} onClick={() => void showPlan(3)}>Three months</button>
        {!plan.threeMonth.unlocked && <span className="small">Three months opens after you export {plan.threeMonth.exported + plan.threeMonth.needed} pieces of content. You have exported {plan.threeMonth.exported}.</span>}
      </div>
      {Array.from({ length: Math.ceil(plan.slots.length / 12) }, (_, block) => <details key={block} open={block === 0} style={{ marginTop: "var(--s-4)" }}>
        <summary>Weeks {block * 4 + 1} to {block * 4 + 4}</summary>
        <ul className="rows">{plan.slots.slice(block * 12, block * 12 + 12).map((s) => {
          const planned = items.some((i) => i.date === s.date && i.channel === s.channel);
          return <li className="row" key={`${s.date}-${s.channel}`}>
            <div className="row-main"><p className="finding-title">{s.objective}</p><p>{slotDay(s.date)} · {CHANNELS[s.channel as keyof typeof CHANNELS] ?? s.channel}</p><p className="small">{s.hint}</p>
              {planned ? <p className="small"><strong>Planned</strong></p> : canWrite && <p><button className="btn-link" onClick={() => chooseSlot(s)}>Plan this</button></p>}</div>
          </li>;
        })}</ul>
      </details>)}
    </Section>}
    {canWrite && <Section title={editing ? "Edit calendar entry" : "Plan a post"} id="add">
      {assets.length === 0 ? <p><Link href="/content#generate">Create your first draft</Link> before planning a post. Manual drafts work without AI.</p> : <form style={{ maxWidth: 560 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Content draft"><select className="input" disabled={!!editing} value={form.contentAssetId} required onChange={(e) => setForm({ ...form, contentAssetId: e.target.value })}><option value="">Choose a draft</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>
        <Field label="Posting date"><input className="input" type="date" value={form.date} required onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Channel"><select className="input" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>{Object.entries(CHANNELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Objective" hint="For example: explain a program result or invite volunteer applications."><input className="input" value={form.objective} minLength={3} maxLength={300} required onChange={(e) => setForm({ ...form, objective: e.target.value })} /></Field>
        <Field label="Responsible person"><input className="input" value={form.assignee} maxLength={120} required onChange={(e) => setForm({ ...form, assignee: e.target.value })} /></Field>
        <div className="actions"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save calendar entry"}</button>{editing && <button type="button" className="btn-link" onClick={() => setEditing(null)}>Cancel editing</button>}</div>
      </form>}
    </Section>}
  </>;
}
export default function CalendarPage() { return <AppShell>{(me) => hasFeature(me.plan, "content") ? <Calendar me={me} /> : <PlanLocked feature="content" title="Content calendar" />}</AppShell>; }
