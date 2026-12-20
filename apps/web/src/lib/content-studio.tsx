"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "./api";
import { Field, Mark, Message, PageHead, Section, useGuard, type Me } from "./ui";
import { contentReviewQueue, downloadText, missingContentConsent, type Asset, type Consent } from "./content";
import type { Capabilities } from "./capabilities";
import { readSlot, slotCalendarHref, type CalendarSlot } from "./calendar";
import { EmailToolPanel } from "./email-tool";

const TABS = ["Library", "New draft", "Brand voice", "Consent"] as const;
const KIND: Record<string, string> = { social_post: "Social post", case_study: "Case study", quote: "Quote", email_campaign: "Email campaign" };
const blank = () => ({ kind: "social_post", title: "", body: "", facts: "", people: "", noPeople: false });

/** The handoff's limit-reached message (section 3), with the reset date in India time. */
function limitMessage(resetsAt: string): string {
  const date = new Date(resetsAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  return `You've used this month's drafts. They reset on ${date}, or move up a plan.`;
}

export function ContentStudio({ me, emailOnly = false }: { me: Me; emailOnly?: boolean }) {
  const [tab, setTab] = useState<number>(0), [loading, setLoading] = useState(true);
  const [assets, setAssets] = useState<Asset[]>([]), [consents, setConsents] = useState<Consent[]>([]), [voice, setVoice] = useState("");
  const [caps, setCaps] = useState<Capabilities | null>(null), [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Asset | null>(null), [draft, setDraft] = useState(() => ({ ...blank(), kind: emailOnly ? "email_campaign" : "social_post" })), [manual, setManual] = useState(true);
  const [reviewed, setReviewed] = useState(false), [search, setSearch] = useState(""), [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState<string | null>(null), [success, setSuccess] = useState<string | null>(null);
  const [consent, setConsent] = useState({ subjectName: "", scope: "story", evidenceNote: "" });
  const [slot, setSlot] = useState<CalendarSlot | null>(null);
  const [packReturn, setPackReturn] = useState<string | null>(null);
  const guard = useGuard(setMessage), canWrite = me.role !== "viewer" && !me.readOnlyDemo;
  const visible = assets.filter((asset) => (filter === "all" || asset.status === filter) && `${asset.title} ${asset.body}`.toLowerCase().includes(search.toLowerCase()));
  const current = visible.find((asset) => asset.id === selected) ?? visible[0];
  const queue = contentReviewQueue(assets, consents);
  const load = useCallback(async () => {
    const [workspace, capabilities] = await Promise.all([
      api<{ assets: Asset[]; consents: Consent[]; brandKit: { voice: string } | null }>("/content/workspace"), api<Capabilities>("/organization/capabilities"),
    ]);
    setAssets(emailOnly ? workspace.assets.filter(a => a.kind === "email_campaign") : workspace.assets); setConsents(workspace.consents); setVoice(workspace.brandKit?.voice ?? ""); setCaps(capabilities);
  }, [emailOnly]);
  useEffect(() => { void guard(async () => { try { await load(); } finally { setLoading(false); } }); }, [guard, load]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search), requested = params.get("tab");
    setSlot(readSlot(params));
    if (params.get("asset")) setSelected(params.get("asset"));
    if (params.get("pack")) setPackReturn(`/campaigns/packs?id=${encodeURIComponent(params.get("pack")!)}${params.get("item") ? `&item=${encodeURIComponent(params.get("item")!)}` : ""}`);
    if (requested === "consent") setTab(3); else if (requested === "voice" || requested === "brand") setTab(2);
    else if (requested === "create" || params.has("topic") || window.location.hash === "#generate") setTab(1);
    if (params.get("topic")) setDraft((value) => ({ ...value, title: params.get("topic")!.slice(0, 120) }));
    if (params.get("kind") === "email_campaign") setDraft((value) => ({ ...value, kind: "email_campaign" }));
  }, []);
  useEffect(() => { setReviewed(false); }, [current?.id, current?.revision]);
  const run = (fn: () => Promise<void>) => guard(async () => { setBusy(true); setSuccess(null); try { await fn(); } finally { setBusy(false); } });
  function chooseTab(index: number) { setTab(index); setMessage(null); setSuccess(null); }
  const isEmail = draft.kind === "email_campaign";
  // Posts and email campaigns have separate monthly limits (plan_configs); each kind shows only when the plan includes it.
  const kinds = Object.entries(KIND).filter(([value]) => !caps || (value === "email_campaign" ? caps.features.email_campaigns.included : caps.features.social_posts.included));
  const exhausted = !!caps && (isEmail ? caps.content.emailCampaigns.used >= caps.content.emailCampaigns.allowance : caps.content.used >= caps.content.allowance);
  const missing = missingContentConsent(current, consents);
  async function save() {
    await run(async () => {
      const people = draft.people.split(",").map((name) => name.trim()).filter(Boolean), facts = draft.facts.split("\n").map((fact) => fact.trim()).filter(Boolean);
      const data = { title: draft.title, body: draft.body, facts, beneficiaryRefs: people, noBeneficiaryIdentified: draft.noPeople };
      const saved = editing ? await api<Asset>(`/content/${editing.id}`, { method: "PATCH", body: { ...data, revision: editing.revision } })
        : await api<Asset>(manual ? "/content" : "/content/generate", { method: "POST", body: manual ? { ...data, kind: draft.kind } : { kind: draft.kind, topic: draft.title, facts, beneficiaries: people, noBeneficiaryIdentified: draft.noPeople } });
      await load(); setSelected(saved.id); setSearch(""); setFilter("all"); setEditing(null); setDraft({ ...blank(), kind: emailOnly ? "email_campaign" : "social_post" }); setTab(0); setSuccess("Draft saved. Review this version before approving it.");
    });
  }
  return <>
    {!emailOnly && caps?.contentPacks?.enabled && !packReturn && <div className="content-sheet pack-entry"><div><span className="eyebrow">Monthly content pilot</span><h2>Your seven-piece production checklist</h2><p>Agree the brief, review each version and track manual handoffs.</p></div><Link className="btn" href="/campaigns/packs">Open monthly packs →</Link></div>}
    {packReturn && <div className="readiness-note"><Link href={packReturn}>← Return to the monthly pack</Link><p className="small">Copy edits require a new pack review. A generic content approval does not accept the pack version.</p></div>}
    <div className="workspace-page-head"><PageHead title={emailOnly ? "Email automations" : "Draft library"}>{emailOnly ? "Review campaigns here. Schedule delivery in your email tool." : <>Review, approve and share your drafts. <Link href="/write">Write a new one →</Link></>}</PageHead>{canWrite && tab !== 1 && (!emailOnly || assets.length > 0) && <button className="btn" onClick={() => { setEditing(null); setDraft({ ...blank(), kind: emailOnly ? "email_campaign" : "social_post" }); chooseTab(1); }}><svg className="btn-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span>{emailOnly ? "Create email campaign" : "New draft"}</span></button>}</div>
    {!emailOnly && <div className="workspace-tabs" role="tablist" aria-label="Content workspace" onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? 3 : (tab + (event.key === "ArrowRight" ? 1 : -1) + 4) % 4;
      chooseTab(next); document.getElementById(`studio-tab-${next}`)?.focus();
    }}>{TABS.map((label, index) => <button key={label} id={`studio-tab-${index}`} role="tab" aria-selected={tab === index} aria-controls={`studio-panel-${index}`} tabIndex={tab === index ? 0 : -1} onClick={() => chooseTab(index)}>{label}</button>)}</div>}
    {emailOnly && tab === 3 && <button className="btn-link" onClick={() => chooseTab(0)}>Back to campaigns</button>}
    <Message text={message} /><Message text={success} tone="ok" />
    {loading ? <div className="skeleton-rows" role="status" aria-label="Loading your content workspace"><span /><span /><span /></div> : <section role={emailOnly ? undefined : "tabpanel"} id={`studio-panel-${tab}`} aria-labelledby={emailOnly ? undefined : `studio-tab-${tab}`}>
      {tab === 0 && <>
        {queue.length > 0 && <section className="card review-queue" aria-labelledby="review-queue-title">
          <div className="card-head"><div><h2 id="review-queue-title" className="review-queue-title">Waiting for review <span className="review-count">{queue.length}</span></h2><p className="small">Your team approves every piece before it leaves SEctOr.</p></div></div>
          <ul className="review-list">{queue.map((item) => {
            const gaps = item.missingConsentFor;
            return <li key={item.id} className="review-item">
              <div className="review-item-main">
                <p className="review-item-title"><strong>{item.title}</strong></p>
                <p className="chips"><span className="chip">{KIND[item.kind] ?? item.kind}</span><span className="chip">Version {item.revision}</span>{item.aiGenerated && <span className="chip chip-ai"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /></svg>AI draft</span>}</p>
                {gaps.length > 0 && <p className="consent-gap"><Mark passed={false} /><span>No consent recorded for {gaps.join(", ")}</span></p>}
              </div>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setSelected(item.id); setFilter("all"); setSearch(""); document.querySelector(".content-sheet")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Review</button>
            </li>;
          })}</ul>
        {emailOnly && tab === 0 && !assets.length && caps?.features.email_tool.included && <EmailToolPanel me={me} consentMissing={false} />}
    </section>}
        {assets.length > 0 && <div className="library-toolbar"><input className="input" aria-label="Search content library" placeholder="Search your drafts…" value={search} onChange={(e) => setSearch(e.target.value)} /><select className="input" aria-label="Filter content status" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">All content</option><option value="draft">Drafts</option><option value="approved">Approved</option><option value="exported">Exported</option></select></div>}
        {assets.length === 0 ? <div className="studio-empty"><h2>{emailOnly ? "No campaigns yet" : "Your first draft"}</h2><p>Write a manual draft, add your source facts, then review it with your team.</p>{canWrite && <button className="btn" onClick={() => chooseTab(1)}>{emailOnly ? "Create email campaign" : "Create your first draft"}</button>}</div> : <div className="studio-workspace">
          <div className="mobile-content-picker"><Field label="Draft to review"><select className="input" aria-label="Draft to review" value={current?.id ?? ""} onChange={(event) => setSelected(event.target.value)}>{visible.map((asset) => <option key={asset.id} value={asset.id}>{asset.title} · {asset.status}</option>)}</select></Field>{!visible.length && <p className="muted">No drafts match your filter.</p>}</div><div className="content-register" aria-label="Content library">{!visible.length && <p className="muted">No drafts match your filter.</p>}{visible.map((asset) => <button className={`content-register-item ${current?.id === asset.id ? "selected" : ""}`} key={asset.id} onClick={() => setSelected(asset.id)} aria-pressed={current?.id === asset.id}><span className="small">{KIND[asset.kind]} · v{asset.revision}</span><strong>{asset.title}</strong><span className="small">{asset.body.slice(0, 96)}{asset.body.length > 96 ? "…" : ""}</span><span className="status-badge">{asset.status === "draft" ? "Needs review" : asset.status === "approved" ? "Approved" : "Exported"}</span></button>)}</div>
          {current && <article className="content-sheet"><h2>{current.title}</h2><p className="small sheet-meta">{KIND[current.kind]} · version {current.revision}</p><p className="draft-body">{current.body}</p>
            <details><summary>Source facts ({current.facts?.length ?? 0})</summary><ul>{current.facts?.map((fact, index) => <li key={index}>{fact}</li>)}</ul></details>
            <div className="readiness-note"><strong>{missing.length ? "Consent needed" : "Consent check"}</strong><p className="small">{missing.length ? `Active consent is missing for ${missing.join(", ")}.` : current.beneficiaryRefs.length ? "Active consent is on file for the people featured. It is checked again on every export." : "This draft declares that no beneficiary is identified."}</p>{missing.length > 0 && <button className="btn-link" onClick={() => chooseTab(3)}>Manage consent →</button>}</div>
            {current.designId ? <div className="actions"><Link className="btn" href={`/media?design=${encodeURIComponent(current.designId)}`}>Open the design</Link><span className="small">Check the pictures, edit and approve it in the Design studio.</span></div> : canWrite && <div className="stack-3">{current.status === "draft" && <label className="checkbox-row"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} />I checked the facts, wording and people featured in this version.</label>}<div className="actions">
              <button className="btn btn-quiet" disabled={busy} onClick={() => { setEditing(current); setManual(true); setDraft({ kind: current.kind, title: current.title, body: current.body, facts: (current.facts ?? []).join("\n"), people: current.beneficiaryRefs.join(", "), noPeople: !current.beneficiaryRefs.length }); chooseTab(1); }}>Edit draft</button>
              {current.status === "draft" ? <button className="btn" disabled={busy || !reviewed} onClick={() => void run(async () => { await api(`/content/${current.id}/approve`, { method: "POST", body: { revision: current.revision } }); await load(); setSuccess("Draft approved. Consent is checked before download or handoff."); })}>Approve this version</button> : <button className="btn" disabled={busy || missing.length > 0} onClick={() => void run(async () => { const out = await api<{ title: string; body: string }>(`/content/${current.id}/export`, { method: "POST" }); downloadText(out.title, out.body); await load(); setSuccess("Text downloaded for manual posting."); })}>Download text</button>}
              <Link className="btn-link" href={slot ? slotCalendarHref(slot, current.id) : `/calendar?asset=${encodeURIComponent(current.id)}#add`}>Add to calendar</Link>
            </div></div>}
            {current.kind === "email_campaign" && caps?.features.email_tool.included && <EmailToolPanel me={me} asset={current} consentMissing={missing.length > 0} />}
          </article>}
        </div>}
      </>}
      {tab === 1 && (canWrite ? <div className={emailOnly ? "email-compose" : "studio-workspace studio-compose"}>
        <form className="content-sheet" onSubmit={(event) => { event.preventDefault(); void save(); }}><h2>{editing ? `Refine version ${editing.revision}` : emailOnly ? "New email campaign" : "What story will you tell?"}</h2>
          {slot && <p className="context-note">For your calendar on {slot.date}. {slot.hint}</p>}
          {!editing && (!emailOnly || caps?.content.generation) && <div className="segmented-control" aria-label="Writing mode"><button type="button" aria-pressed={manual} onClick={() => setManual(true)}>Write manually</button><button type="button" aria-pressed={!manual} disabled={!caps?.content.generation} onClick={() => setManual(false)}>Draft with AI</button></div>}
          {!emailOnly && !caps?.content.generation && !editing && <p className="small muted">AI drafting needs a configured provider. Your manual workspace is ready.</p>}
          {exhausted && !editing && <Message text={limitMessage(caps!.content.resetsAt)} />}
          {!emailOnly && <Field label="Content type"><select className="input" value={draft.kind} disabled={!!editing} onChange={(event) => setDraft({ ...draft, kind: event.target.value })}>{kinds.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>}
          <Field label={isEmail ? "Subject line" : "Title"}><input className="input" required minLength={3} maxLength={120} value={draft.title} placeholder={isEmail ? "What your supporters will see in their inbox" : "A useful update for your community"} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></Field>
          {(manual || editing) && <Field label={emailOnly ? "Email body" : "Draft text"}><textarea className="input draft-editor" required minLength={3} maxLength={20000} rows={9} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} placeholder="Start with what happened. Make the next step clear." /></Field>}
          <Field label="Source facts" hint="One per line. Include the source and reporting period."><textarea className="input" required value={draft.facts} rows={4} placeholder="Program register, November 2026: 18 teachers completed the workshop." onChange={(event) => setDraft({ ...draft, facts: event.target.value })} /></Field>
          <Field label="People featured" hint="Full names, separated by commas. Declared names are masked before AI drafting."><input className="input" value={draft.people} onChange={(event) => setDraft({ ...draft, people: event.target.value, noPeople: false })} /></Field>
          {!draft.people.trim() && <label className="checkbox-row"><input type="checkbox" required checked={draft.noPeople} onChange={(event) => setDraft({ ...draft, noPeople: event.target.checked })} />I confirm this draft identifies no beneficiary.</label>}
          <p className="small">{!editing && caps && (isEmail ? `${caps.content.emailCampaigns.used} of ${caps.content.emailCampaigns.allowance} campaigns used. ` : `${caps.content.used} of ${caps.content.allowance} posts used. `)}{editing ? "Saving creates a new version and resets approval." : isEmail ? "Each new campaign uses one of this month's email campaigns. Edits do not use another." : "Each new draft uses one of this month's posts. Edits do not use another."}</p><div className="actions"><button className="btn" disabled={busy || (!editing && exhausted)}>{busy ? "Saving…" : editing ? "Save new version" : manual ? "Save draft" : "Generate draft"}</button>{(editing || emailOnly) && <button type="button" className="btn-link" onClick={() => { setEditing(null); chooseTab(0); }}>Cancel</button>}</div>
        </form>{!emailOnly && <aside className="studio-guidance"><h2>Specific facts.<br />Human stories.</h2><ol><li><strong>Bring the evidence.</strong><p>Use real program facts and name their source.</p></li><li><strong>Keep their dignity.</strong><p>Declare people featured and record permission before sharing.</p></li><li><strong>Review before release.</strong><p>Approval belongs to your team. AI never publishes for you.</p></li></ol><Link href="/calendar">Open the social media calendar →</Link></aside>}
      </div> : <p>Your viewer role can read drafts. Ask an owner or staff member to create one.</p>)}
      {tab === 2 && <div className="studio-workspace"><form className="content-sheet" onSubmit={(event) => { event.preventDefault(); void run(async () => { await api("/brand-kit", { method: "PUT", body: { voice } }); setSuccess("Brand voice saved for future drafts."); }); }}><h2>A voice your community recognizes</h2><Field label="Brand voice" hint="Describe your tone, words to use or avoid, and how you talk about your community."><textarea className="input" rows={9} minLength={10} maxLength={4000} required disabled={!canWrite} value={voice} onChange={(event) => setVoice(event.target.value)} /></Field>{canWrite && <button className="btn" disabled={busy}>Save brand voice</button>}</form><aside className="studio-guidance"><h3>Start with three choices</h3><p>How formal are you? Which facts matter most? How do you describe the people you work with?</p><p className="small">Your voice guides AI drafts when a provider is enabled. It never replaces source facts or consent.</p></aside></div>}
      {tab === 3 && <div className="studio-workspace"><Section title="Permission, on record"><p className="muted">Consent is checked again whenever content leaves SEctOr.</p>{consents.length ? <ul className="rows">{consents.map((record) => <li key={record.id}><div className="row-main"><strong>{record.subjectName}</strong><p className="small">{record.scope} · {record.revokedAt ? "Revoked" : "Active"}</p><p className="small">{record.evidenceNote}</p></div>{canWrite && !record.revokedAt && <button className="btn-link" disabled={busy} onClick={() => { if (window.confirm(`Revoke ${record.subjectName}'s consent? Future exports using it will be blocked.`)) void run(async () => { await api(`/consents/${record.id}/revoke`, { method: "POST" }); await load(); setSuccess("Consent revoked."); }); }}>Revoke</button>}</li>)}</ul> : <p className="studio-empty">No consent records yet.</p>}</Section>
        {canWrite && <form className="content-sheet" onSubmit={(event) => { event.preventDefault(); void run(async () => { await api("/consents", { method: "POST", body: consent }); setConsent({ subjectName: "", scope: "story", evidenceNote: "" }); await load(); setSuccess("Consent recorded."); }); }}><h2>Record consent</h2><Field label="Person’s full name"><input className="input" required minLength={2} maxLength={200} value={consent.subjectName} onChange={(event) => setConsent({ ...consent, subjectName: event.target.value })} /></Field><Field label="Permission covers"><select className="input" value={consent.scope} onChange={(event) => setConsent({ ...consent, scope: event.target.value })}><option value="story">Story</option><option value="quote">Quote</option><option value="photo">Photo</option><option value="all">All uses above</option></select></Field><Field label="Evidence of permission" hint="How, when, and where permission was recorded."><textarea className="input" required minLength={3} maxLength={1000} rows={4} value={consent.evidenceNote} onChange={(event) => setConsent({ ...consent, evidenceNote: event.target.value })} /></Field><button className="btn" disabled={busy}>Record consent</button></form>}
      </div>}
    </section>}
  </>;
}
