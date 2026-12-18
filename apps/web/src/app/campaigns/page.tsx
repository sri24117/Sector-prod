"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { hasFeature } from "@sector/shared/plans";
import { api } from "../../lib/api";
import { AppShell, Field, Message, PageHead, PlanLocked, Section, useGuard, type Me } from "../../lib/ui";
import { downloadText, type Asset } from "../../lib/content";
import { CHANNELS } from "../../lib/calendar";
import type { Capabilities } from "../../lib/capabilities";

type Channel = { id: string; name: string; identifier: string; disabled: boolean; supported: boolean };
type CalendarEntry = { id: string; title: string; date: string; channel: string; objective: string; assignee: string; status: string };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function CampaignStudio({ me }: { me: Me }) {
  const [assets, setAssets] = useState<Asset[]>([]), [entries, setEntries] = useState<CalendarEntry[]>([]), [caps, setCaps] = useState<Capabilities | null>(null);
  const [assetId, setAssetId] = useState(""), [channels, setChannels] = useState<string[]>(["facebook"]), [date, setDate] = useState(today);
  const [objective, setObjective] = useState(""), [assignee, setAssignee] = useState(me.name), [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<{ connected: boolean; channels: Channel[] }>({ connected: false, channels: [] });
  const [apiKey, setApiKey] = useState(""), [selectedChannels, setSelectedChannels] = useState<string[]>([]), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState<string | null>(null), [success, setSuccess] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ postId: string; integration: string }[]>([]);
  const guard = useGuard(setMessage), canWrite = me.role !== "viewer", canDistribute = hasFeature(me.plan, "distribution");
  const asset = assets.find((item) => item.id === assetId);
  const loadConnection = useCallback(async () => { if (canDistribute) setConnection(await api("/connections/postiz")); }, [canDistribute]);
  useEffect(() => { void guard(async () => {
    try {
      const [content, calendar, capabilities] = await Promise.all([api<Asset[]>("/content"), api<CalendarEntry[]>("/calendar"), api<Capabilities>("/organization/capabilities")]);
      setAssets(content); setEntries(calendar); setCaps(capabilities);
      const selected = new URLSearchParams(window.location.search).get("asset"); setAssetId(content.find((item) => item.id === selected)?.id ?? content[0]?.id ?? "");
      await loadConnection();
    } finally { setLoading(false); }
  }); }, [guard, loadConnection]);
  useEffect(() => { setConfirmed(false); setReceipt([]); }, [assetId, selectedChannels]);
  const run = (fn: () => Promise<void>) => guard(async () => { setBusy(true); setSuccess(null); try { await fn(); } finally { setBusy(false); } });
  const toggle = (value: string, values: string[], set: (values: string[]) => void) => set(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  async function downloadPackage() {
    if (!asset) return;
    await run(async () => {
      const out = await api<{ title: string; body: string }>(`/content/${asset.id}/export`, { method: "POST" });
      const body = [`Objective: ${objective || "Not specified"}`, `Planned date (Asia/Kolkata): ${date}`, `Responsible: ${assignee}`, ...channels.map((channel) => `\n--- ${CHANNELS[channel as keyof typeof CHANNELS]} ---\n${out.body}`)].join("\n");
      downloadText(`${out.title} campaign`, body); setSuccess("Campaign pack downloaded. Review each caption and its media before posting manually.");
    });
  }
  return <>
    {caps?.contentPacks?.enabled && <div className="content-sheet pack-entry"><div><span className="eyebrow">Monthly content pilot</span><h2>Your seven-piece production checklist</h2><p>Agree the brief, review each version and track manual handoffs.</p></div><Link className="btn" href="/campaigns/packs">Open monthly packs →</Link></div>}
    <div className="workspace-page-head"><PageHead title="Campaign Studio">One story. A clear purpose. The right channels.</PageHead><Link href="/content" className="btn btn-quiet">Open content library →</Link></div>
    <div className="studio-stats"><div><span>Content pieces</span><strong>{assets.length}</strong></div><div><span>Approved or exported</span><strong>{assets.filter((item) => item.status !== "draft").length}</strong></div><div><span>Planned posts</span><strong>{entries.length}</strong></div><div><span>Distribution</span><strong className="stat-word">{connection.connected ? "Postiz connected" : "Manual handoff"}</strong></div></div>
    <Message text={message} /><Message text={success} tone="ok" />
    {loading ? <p className="workspace-loading" role="status">Opening your campaign workspace…</p> : assets.length === 0 ? <div className="studio-empty"><h2>Start with a story worth sharing</h2><p>Create a draft, bring the facts, and review it before distribution.</p><Link className="btn" href="/content?tab=create">Create your first draft</Link></div> : <div className="campaign-grid">
      <div className="content-sheet"><h2>Give this story a purpose</h2><form onSubmit={(event) => { event.preventDefault(); if (!asset) return; void run(async () => {
        const result = await api<{ entries: CalendarEntry[] }>("/campaigns", { method: "POST", body: { contentAssetId: asset.id, revision: asset.revision, channels, date, objective, assignee } });
        setEntries(await api<CalendarEntry[]>("/calendar")); setSuccess(`${result.entries.length} posts added to your calendar. They are planned for manual posting.`);
      }); }}>
        <Field label="Content draft"><select className="input" value={assetId} onChange={(event) => setAssetId(event.target.value)}>{assets.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.status}</option>)}</select></Field>
        <Field label="Campaign objective"><input className="input" required minLength={3} maxLength={300} value={objective} onChange={(event) => setObjective(event.target.value)} placeholder="Invite local volunteers to the reading program" disabled={!canWrite} /></Field>
        <fieldset className="channel-fieldset"><legend>Channels</legend><div className="channel-options">{Object.entries(CHANNELS).map(([value, label]) => <label key={value} className="channel-choice"><input type="checkbox" checked={channels.includes(value)} disabled={!canWrite} onChange={() => toggle(value, channels, setChannels)} /><span>{label}</span></label>)}</div></fieldset>
        <div className="form-grid"><Field label="Planned date"><input className="input" type="date" required value={date} disabled={!canWrite} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Responsible person"><input className="input" required maxLength={120} value={assignee} disabled={!canWrite} onChange={(event) => setAssignee(event.target.value)} /></Field></div>
        <p className="small muted">Dates use Asia/Kolkata. Planning a post does not schedule it with a provider.</p>{canWrite && <div className="actions"><button className="btn" disabled={busy || !channels.length}>Save to calendar</button><Link className="btn-link" href="/calendar">View calendar →</Link></div>}
      </form></div>
      <aside className="content-sheet campaign-preview"><h2>{asset?.title}</h2><span className="status-badge">{asset?.status} · version {asset?.revision}</span><p className="draft-body">{asset?.body}</p><p className="small">{asset?.beneficiaryRefs.length ? `Features ${asset.beneficiaryRefs.join(", ")}. Active consent is required at handoff.` : "No beneficiary is declared in this draft."}</p>
        {asset?.status === "draft" && <div className="readiness-note"><strong>Approval comes first</strong><p className="small">You can plan this draft now. Review and approve it in Content Studio before exporting or sending it.</p><Link href="/content">Review in Content Studio →</Link></div>}
        {canWrite && <button className="btn btn-quiet" disabled={busy || !channels.length || asset?.status === "draft"} onClick={() => void downloadPackage()}>Download manual campaign pack</button>}
      </aside>
    </div>}
    <Section title="Postiz distribution" id="distribution"><div className="content-sheet"><div className="card-head"><div><h3>Stage your approved story across channels</h3><p className="small">Optional connection</p></div><span className="status-badge">{canDistribute ? connection.connected ? "Connected" : "Needs connection" : "Pro & Max"}</span></div>
      <p className="prose">Postiz receives approved text as drafts for your final platform review. Publishing and media setup happen in Postiz. Manual campaign packs remain available on Growth and above.</p>
      {!canDistribute ? <Link href="/plan" className="btn-link">See plan access →</Link> : <>
        {!connection.connected && me.role === "owner" && <form className="connection-form" onSubmit={(event) => { event.preventDefault(); void run(async () => { await api("/connections/postiz", { method: "POST", body: { apiKey } }); setApiKey(""); await loadConnection(); setSuccess("Postiz connected. Choose the destination channels below."); }); }}><Field label="Postiz API key" hint="Use a dedicated Postiz workspace for this organization. The key is encrypted and never returned."><input className="input" type="password" autoComplete="off" required minLength={8} maxLength={2000} value={apiKey} onChange={(event) => setApiKey(event.target.value)} /></Field><button className="btn" disabled={busy}>Connect Postiz</button></form>}
        {!connection.connected && me.role !== "owner" && <p className="small">Ask an organization owner to connect its Postiz workspace.</p>}
        {connection.connected && <><div className="actions"><button className="btn btn-quiet" disabled={busy} onClick={() => void run(loadConnection)}>Refresh channels</button>{me.role === "owner" && <button className="btn-link" disabled={busy} onClick={() => void run(async () => { await api("/connections/postiz", { method: "DELETE" }); setConnection({ connected: false, channels: [] }); setSelectedChannels([]); setSuccess("Postiz disconnected from SEctOr."); })}>Disconnect</button>}</div>
          <fieldset className="channel-fieldset"><legend>Connected Postiz destinations</legend><div className="channel-options">{connection.channels.map((channel) => <label className="channel-choice" key={channel.id}><input type="checkbox" checked={selectedChannels.includes(channel.id)} disabled={!canWrite || !channel.supported} onChange={() => toggle(channel.id, selectedChannels, setSelectedChannels)} /><span>{channel.name}<small>{channel.identifier}{channel.disabled ? " · reconnect in Postiz" : !channel.supported ? " · use manual media handoff" : ""}</small></span></label>)}</div>{!connection.channels.length && <p className="small">Connect your platform accounts in Postiz, then refresh this list.</p>}</fieldset>
          {canWrite && <><label className="checkbox-row"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I reviewed this version and approve sending its text to the selected Postiz channels as drafts.</label><button className="btn" disabled={busy || !asset || asset.status === "draft" || !confirmed || !selectedChannels.length} onClick={() => void run(async () => {
            const result = await api<{ receipts: typeof receipt; duplicate: boolean }>(`/content/${asset!.id}/postiz-draft`, { method: "POST", body: { revision: asset!.revision, integrationIds: selectedChannels, confirm: true } });
            setReceipt(result.receipts); setConfirmed(false); setSuccess(result.duplicate ? "This version was already sent to those channels. Its existing Postiz drafts are ready for review." : "Drafts created in Postiz. Open Postiz to add media, review and publish.");
          })}>{busy ? "Sending…" : "Send as Postiz drafts"}</button></>}
          {!!receipt.length && <div className="readiness-note"><strong>{receipt.length} Postiz drafts ready for review</strong><ul>{receipt.map((item) => <li key={item.postId} className="small">Draft reference: {item.postId}</li>)}</ul><a href="https://postiz.com" target="_blank" rel="noreferrer">Open Postiz →</a></div>}
        </>}
      </>}
      {caps && <p className="small muted">Your plan: {caps.plan}. Automatic social publishing remains unavailable in SEctOr.</p>}
    </div></Section>
    {!!entries.length && <Section title="Your planned posts"><ul className="rows">{entries.slice(0, 12).map((item) => <li key={item.id}><div className="row-main"><strong>{item.title}</strong><p className="small">{item.date} · {CHANNELS[item.channel as keyof typeof CHANNELS]} · {item.assignee}</p><p className="small">{item.objective}</p></div><span className="status-badge">{item.status.replaceAll("_", " ")}</span></li>)}</ul></Section>}
  </>;
}
export default function CampaignPage() { return <AppShell>{(me) => hasFeature(me.plan, "content") ? <CampaignStudio me={me} /> : <PlanLocked feature="content" title="Campaign Studio" />}</AppShell>; }
