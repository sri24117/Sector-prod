"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "./api";
import { Message, PageHead, useGuard, type Me } from "./ui";
import type { Asset } from "./content";
import type { Capabilities } from "./capabilities";
import { splitNames, threadFromHistory, type FactsReply, type HistoryMessage, type Item } from "./write-thread";

// Write: one box, chips for what to make, a list of facts to check, then a draft card that changes
// on request. The server applies every rule (facts only, masked names, allowance, change cap);
// approval and export stay in the draft library, where consent is checked.

export type Kind = "post" | "email" | "story";
export type Language = "en" | "te" | "hi";
export type Channel = "instagram" | "facebook" | "linkedin" | "whatsapp";
export const KINDS: [Kind, string][] = [["post", "Post"], ["email", "Email"], ["story", "Story"]];
export const LANGUAGES: [Language, string][] = [["en", "English"], ["te", "Telugu"], ["hi", "Hindi"]];
export const CHANNELS: [Channel, string][] = [["instagram", "Instagram"], ["facebook", "Facebook"], ["linkedin", "LinkedIn"], ["whatsapp", "WhatsApp"]];
export const EXAMPLES = [
  "We held a free eye camp in our village school on Saturday. 64 people were checked and 12 got glasses.",
  "Our volunteers planted 200 saplings with students from two schools this week.",
  "We need 30 more blankets before the end of the month for the night shelter.",
];
const QUICK_CHANGES = ["Make it shorter", "Make it warmer", "Add a clear ask at the end"];

export function Write({ me }: { me: Me }) {
  const [kind, setKind] = useState<Kind>("post"), [language, setLanguage] = useState<Language>("en"), [channel, setChannel] = useState<Channel>("instagram");
  const [namesSomeone, setNamesSomeone] = useState<boolean | null>(null), [people, setPeople] = useState("");
  const [text, setText] = useState(""), [items, setItems] = useState<Item[]>([]);
  const [caps, setCaps] = useState<Capabilities | null>(null), [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null), [pending, setPending] = useState<{ message: string } | null>(null);
  const guard = useGuard(setMessage, (e) => { if (e.status === 501) { setMessage(e.message); return true; } return false; });
  const canWrite = me.role !== "viewer" && !me.readOnlyDemo;
  const [historyFailed, setHistoryFailed] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const names = namesSomeone ? splitNames(people) : [];

  const load = useCallback(async () => {
    try {
      const history = await api<{ messages: HistoryMessage[]; drafts: Asset[]; maxChanges: number }>("/write/history");
      setItems(threadFromHistory(history.messages, history.drafts, history.maxChanges));
      setHistoryFailed(false);
    } catch { setHistoryFailed(true); }
  }, []);
  useEffect(() => { void load(); void guard(async () => setCaps(await api<Capabilities>("/organization/capabilities"))); }, [guard, load]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); }, [items.length]);

  const isEmail = kind === "email";
  const used = caps ? (isEmail ? caps.content.emailCampaigns : caps.content) : null;
  const left = used ? Math.max(0, used.allowance - used.used) : null;
  const ready = canWrite && namesSomeone !== null && (!namesSomeone || names.length > 0);

  async function send(raw?: string) {
    const said = (raw ?? text).trim(); if (!said || !ready) return;
    const full = pending ? `${pending.message}\n${said}` : said;
    setItems((xs) => [...xs, { type: "user", text: said }]); setText(""); setBusy("Reading what you wrote…");
    await guard(async () => {
      const reply = await api<FactsReply>("/write/facts", { method: "POST", body: { message: full, kind, beneficiaries: names } });
      if (reply.question) { setPending({ message: full }); setItems((xs) => [...xs, { type: "question", text: reply.question! }, { type: "facts", reply, message: full }]); }
      else { setPending(null); setItems((xs) => [...xs, { type: "facts", reply, message: full }]); }
    });
    setBusy(null);
  }

  async function draft(reply: FactsReply) {
    setBusy("Writing your draft…"); setPending(null);
    await guard(async () => {
      const out = await api<{ draft: Asset; changesLeft: number }>("/write/draft", { method: "POST", body: {
        kind, topic: reply.topic, facts: reply.facts, beneficiaries: names, noBeneficiaryIdentified: names.length === 0,
        language, ...(kind === "post" ? { channel } : {}),
      } });
      setItems((xs) => [...xs, { type: "draft", asset: out.draft, changesLeft: out.changesLeft }]);
      await load().catch(() => undefined);
    });
    setBusy(null);
  }

  async function change(asset: Asset, instruction: string, lang?: Language) {
    setBusy("Making that change…");
    await guard(async () => {
      const out = await api<{ draft: Asset; changesLeft: number }>(`/write/${asset.id}/revise`, { method: "POST", body: { instruction, revision: asset.revision, language: lang ?? language } });
      setItems((xs) => [...xs.filter((x) => !(x.type === "draft" && x.asset.id === asset.id)), { type: "user", text: instruction }, { type: "draft", asset: out.draft, changesLeft: out.changesLeft }]);
    });
    setBusy(null);
  }

  return <div className="write-page">
    <PageHead title="Write">Tell me what happened. I'll turn it into a post, an email or a story, using only what you tell me.</PageHead>
    <p className="write-meter small" aria-live="polite">{left === null ? "" : `${left} of ${used!.allowance} ${isEmail ? "email drafts" : "drafts"} left this month`}{caps && !caps.content.generation ? " · AI writing is not switched on yet" : ""}</p>
    {historyFailed && <p role="alert">Your writing history could not load. <button className="btn-link" onClick={() => void load()}>Retry history</button></p>}
    <Message text={message} />

    <div className="write-thread" aria-live="polite">
      {items.length === 0 && <div className="write-empty"><h2>What happened this week?</h2><p className="muted">Tap an example to start, or type your own.</p>
        <div className="write-examples">{EXAMPLES.map((ex) => <button key={ex} type="button" className="write-example" onClick={() => setText(ex)}>{ex}</button>)}</div></div>}
      {items.map((item, i) => {
        if (item.type === "user") return <p key={i} className="write-bubble write-bubble-user">{item.text}</p>;
        if (item.type === "question") return <p key={i} className="write-bubble write-bubble-claude">{item.text}</p>;
        if (item.type === "facts") return <FactsCard key={i} reply={item.reply} busy={!!busy || !canWrite} onDraft={(r) => void draft(r)} />;
        return <DraftCard key={`${item.asset.id}-${item.asset.revision}`} asset={item.asset} changesLeft={item.changesLeft} busy={!!busy || !canWrite} language={language} onChange={(a, ins, lang) => void change(a, ins, lang)} />;
      })}
      {busy && <p className="write-bubble write-bubble-claude write-busy" role="status">{busy}</p>}
      <div ref={endRef} />
    </div>

    {canWrite ? <form className="write-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <div className="write-chips" role="group" aria-label="What to make">{KINDS.map(([k, label]) => <button key={k} type="button" className="write-chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>)}</div>
      <details className="workspace-disclosure"><summary>Language and channel</summary>
      {kind === "post" && <div className="write-chips" role="group" aria-label="Where it goes">{CHANNELS.map(([c, label]) => <button key={c} type="button" className="write-chip" aria-pressed={channel === c} onClick={() => setChannel(c)}>{label}</button>)}</div>}
      <div className="write-chips" role="group" aria-label="Language">{LANGUAGES.map(([l, label]) => <button key={l} type="button" className="write-chip" aria-pressed={language === l} onClick={() => setLanguage(l)}>{label}</button>)}</div>
      </details>
      <fieldset className="write-people"><legend className="small">Does this name someone you help?</legend>
        <label><input type="radio" name="names-someone" checked={namesSomeone === false} onChange={() => setNamesSomeone(false)} /> No</label>
        <label><input type="radio" name="names-someone" checked={namesSomeone === true} onChange={() => setNamesSomeone(true)} /> Yes</label>
        {namesSomeone && <input className="input" aria-label="Their full names, separated by commas" placeholder="Full names, separated by commas" value={people} onChange={(e) => setPeople(e.target.value)} />}
        {namesSomeone && <span className="small muted">Names are hidden before anything is sent for writing. You'll need their consent on file before sharing.</span>}
      </fieldset>
      <div className="write-input-row">
        <textarea className="input write-input" rows={3} maxLength={4000} value={text} placeholder={pending ? "Answer the question, or add more…" : "What happened this week?"} aria-label="What happened"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <button className="btn" disabled={!!busy || !text.trim() || !ready}>Send</button>
      </div>
      {namesSomeone === null && <p className="small muted">Answer the question about names first.</p>}
    </form> : <p className="muted">Viewers can read drafts. Ask an owner or staff member to write one.</p>}
  </div>;
}

function FactsCard({ reply, busy, onDraft }: { reply: FactsReply; busy: boolean; onDraft: (r: FactsReply) => void }) {
  const [facts, setFacts] = useState(reply.facts.join("\n"));
  const list = facts.split("\n").map((f) => f.trim()).filter(Boolean);
  return <div className="card write-facts">
    <p className="small"><strong>Here's what I'll use.</strong> Change anything that's wrong. I won't add anything else.</p>
    <textarea className="input" rows={Math.min(8, Math.max(2, list.length + 1))} aria-label="Facts for the draft" value={facts} onChange={(e) => setFacts(e.target.value)} />
    <div className="actions"><button type="button" className="btn" disabled={busy || list.length === 0} onClick={() => onDraft({ ...reply, facts: list.slice(0, 20) })}>{reply.question ? "Write it anyway" : "Write the draft"}</button></div>
  </div>;
}

function DraftCard({ asset, changesLeft, busy, language, onChange }: { asset: Asset; changesLeft: number; busy: boolean; language: Language; onChange: (a: Asset, instruction: string, lang?: Language) => void }) {
  const [ask, setAsk] = useState(""), [copied, setCopied] = useState(false);
  const open = asset.status === "draft" && changesLeft > 0;
  const other = LANGUAGES.filter(([l]) => l !== language);
  return <article className="card write-draft">
    <p className="small sheet-meta">{asset.title} · version {asset.revision}{asset.status !== "draft" ? ` · ${asset.status}` : ""}</p>
    <p className="draft-body">{asset.body}</p>
    <div className="write-chips">
      <button type="button" className="write-chip" onClick={() => { void navigator.clipboard?.writeText(asset.body).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "Copied" : "Copy"}</button>
      {open && QUICK_CHANGES.map((q) => <button key={q} type="button" className="write-chip" disabled={busy} onClick={() => onChange(asset, q)}>{q.replace("Make it ", "").replace(/^./, (c) => c.toUpperCase())}</button>)}
      {open && other.map(([l, label]) => <button key={l} type="button" className="write-chip" disabled={busy} onClick={() => onChange(asset, `Rewrite it in ${label}`, l)}>In {label}</button>)}
      {open && <button type="button" className="write-chip" disabled={busy} onClick={() => onChange(asset, "Write a different version with a new opening")}>Another version</button>}
    </div>
    {open && <form className="write-change" onSubmit={(e) => { e.preventDefault(); if (ask.trim()) { onChange(asset, ask.trim()); setAsk(""); } }}>
      <input className="input" maxLength={500} value={ask} placeholder="Ask for a change, like “mention the volunteers”" aria-label="Ask for a change" onChange={(e) => setAsk(e.target.value)} />
      <button className="btn btn-quiet" disabled={busy || !ask.trim()}>Change</button>
    </form>}
    <p className="small muted">{asset.status !== "draft" ? "Approved drafts can't be changed here." : changesLeft > 0 ? `${changesLeft} changes left on this draft. Changes don't use another draft.` : "No changes left on this draft. You can still edit it by hand."}</p>
    <div className="actions">
      <Link className="btn" href={`${asset.kind === "email_campaign" ? "/email-automations" : "/content"}?asset=${encodeURIComponent(asset.id)}`}>Review and approve</Link>
      <Link className="btn-link" href={`/calendar?asset=${encodeURIComponent(asset.id)}#add`}>Add to calendar</Link>
    </div>
  </article>;
}

