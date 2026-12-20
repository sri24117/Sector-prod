"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import { AppShell, Field, Message, PageHead, PlanLocked, useGuard, type Me, meHas } from "../../lib/ui";

interface Snapshot { url: string; capturedAt: string; title: string; description: string; heading: string; headings: string[]; opening: string; wordCount: number; signals: { id: string; label: string; passed: boolean; evidence: string }[] }
interface Comparison { sites: { own: boolean; requestedUrl: string; snapshot: Snapshot | null; score: number | null; error: string | null }[]; method: string }
function BrandPeers({ me }: { me: Me }) {
  const [peers, setPeers] = useState(["", ""]), [result, setResult] = useState<Comparison | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState<string | null>(null), guard = useGuard(setMessage);
  const own = result?.sites[0]?.snapshot;
  const opportunities = own?.signals.filter((signal) => !signal.passed && result?.sites.slice(1).some((site) => site.snapshot?.signals.some((peerSignal) => peerSignal.id === signal.id && peerSignal.passed))) ?? [];
  return <>
    <div className="workspace-page-head"><PageHead title="Peer NGO comparison">Compare your score with peer NGOs you choose.</PageHead><span className="status-badge">Public website comparison</span></div>
    <div className="studio-workspace"><form className="content-sheet" onSubmit={(event) => { event.preventDefault(); void guard(async () => { setBusy(true); setResult(null); try { setResult(await api<Comparison>("/brand/compare", { method: "POST", body: { peers: peers.map((value) => value.trim()).filter(Boolean) } })); } finally { setBusy(false); } }); }}>
      <h2>Choose your reference websites</h2><p className="small">A useful comparison, not a leaderboard.</p><p className="small">Your website: <strong>{me.websiteUrl ?? "Add your website in Organization Profile"}</strong></p>{peers.map((value, index) => <Field key={index} label={`Peer website ${index + 1}${index ? " (optional)" : ""}`}><input className="input" inputMode="url" required={index === 0} maxLength={2048} placeholder="https://organization.org" value={value} disabled={me.role === "viewer"} onChange={(event) => setPeers(peers.map((peer, i) => i === index ? event.target.value : peer))} /></Field>)}<Message text={message} />{me.role !== "viewer" ? <button className="btn" disabled={busy || !me.websiteUrl}>{busy ? "Comparing websites…" : "Compare websites"}</button> : <p>Ask an owner or staff member to run a comparison.</p>}{!me.websiteUrl && <Link href="/account">Add your website →</Link>}
    </form><aside className="studio-guidance"><h2>Find a clearer position</h2><p>Choose organizations serving a similar audience. Compare what they say, how they show impact, and how they invite people to act.</p><ul><li>Page titles and search descriptions</li><li>Mission and heading structure</li><li>Visible impact and involvement actions</li><li>Organization data for search tools</li></ul><p className="small">We read delivered homepage HTML. We do not access private analytics, scrape social platforms, or infer revenue, traffic or donations.</p></aside></div>
    {busy && <p className="workspace-loading" role="status">Reading up to three public homepages. Each website has a short timeout.</p>}
    {result && <>
      <p className="comparison-method">{result.method}</p>
      {!!opportunities.length && <section className="readiness-note"><h2>Where your website can improve first</h2><p className="small">A peer shows these signals that were not found on your delivered homepage. Review the evidence before changing your site.</p><ul>{opportunities.map((item) => <li key={item.id}>{item.label}</li>)}</ul></section>}
      <div className="peer-grid">{result.sites.map((site) => <article className="content-sheet" key={site.requestedUrl}><span className="status-badge" data-tone={site.own ? "success" : undefined}>{site.own ? "Your organization" : "Peer NGO"}</span>{site.score !== null && <p className="peer-score"><strong>{site.score}</strong> / 100 visibility score</p>}<a className="peer-source" href={site.snapshot?.url ?? site.requestedUrl} target="_blank" rel="noreferrer">{new URL(site.requestedUrl).hostname} →</a>{site.snapshot ? <>
        <h2>{site.snapshot.title || "No page title"}</h2><p className="small muted">Captured {new Date(site.snapshot.capturedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p><p>{site.snapshot.description || "No search description found in delivered HTML."}</p>
        <div className="readiness-note"><strong>First impression</strong><p>{site.snapshot.heading || "No H1 found"}</p><p className="small">{site.snapshot.opening}</p></div>
        <ul className="signal-list">{site.snapshot.signals.map((signal) => <li key={signal.id}><div><strong>{signal.label}</strong><span className={`signal-mark ${signal.passed ? "pass" : "attention"}`}>{signal.passed ? "Found" : "Not found"}</span></div><p className="small">{signal.evidence}</p></li>)}</ul>
        <details><summary>Content structure · {site.snapshot.wordCount} words</summary><ul>{site.snapshot.headings.map((heading, index) => <li key={index}>{heading}</li>)}</ul>{!site.snapshot.headings.length && <p>No H2 section headings found.</p>}</details>
      </> : <Message text={site.error} />}</article>)}</div>
    </>}
  </>;
}
export default function CompetitorsPage() { return <AppShell>{(me) => meHas(me, "peer_comparison") ? <BrandPeers me={me} /> : <PlanLocked feature="peer_comparison" title="Peer comparison" />}</AppShell>; }
