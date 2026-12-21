"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import type { Capabilities } from "../../lib/capabilities";
import { ResearchReports } from "./ResearchReports";
import { planRequiredMessage } from "@sector/shared/plans";
import { AccessRecord, AppShell, AuditMap, AuditSummary, Field, FunderTrust, JourneySteps, Message, PageHead, RenderCaveat, RowScore, Section, useGuard, when, type Me, type TrustSignalLike, meHas } from "../../lib/ui";
import { FullReport } from "./FullReport";
import { AuditPrintSummary, type AuditPrintProfile } from "./AuditPrintSummary";

interface Audit { id: string; url: string; score: number; createdAt: string; funderTrust?: TrustSignalLike[] | null }
interface Finding { id: string; checkId: string; passed: boolean; detail: string }
interface Outcome { remediationLogId?: string; mode: "applied" | "manual"; status?: string; beforeScore?: number; afterScore?: number; package?: { title: string; steps: string[] } }
interface ChangeRecord { id: string; status: string; detail: string; payload?: { siteUrl?: string }; createdAt: string }
interface Connection { siteUrl: string; status: string }

function Audits({ me }: { me: Me }) {
  const canWrite = me.role !== "viewer" && !me.readOnlyDemo;
  const canFixLive = meHas(me, "wordpress_fix"); // Starter and above: organization structured data only.
  const [changes, setChanges] = useState<ChangeRecord[]>([]);
  const [audits, setAudits] = useState<Audit[]>([]);
  const [open, setOpen] = useState<{ audit: Audit; findings: Finding[]; fresh: boolean } | null>(null);
  const [outcome, setOutcome] = useState<Record<string, Outcome>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [printSummary, setPrintSummary] = useState<{ audit: Audit; findings: Finding[]; profile: AuditPrintProfile } | null>(null);
  const [website, setWebsite] = useState<string | null>(me.websiteUrl);
  const [editSite, setEditSite] = useState(!me.websiteUrl);
  const [siteInput, setSiteInput] = useState(me.websiteUrl ?? "");
  const [proposal, setProposal] = useState<{ id: string; siteUrl: string; previous: unknown; jsonLd: unknown; approvalToken: string } | null>(null);
  const [conn, setConn] = useState<Connection | null>(null);
  const [showConnection, setShowConnection] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [pendingFinding, setPendingFinding] = useState<Finding | null>(null);
  useEffect(() => {
    function followLink() {
      if (window.location.hash === "#full-report") setReportOpen(true);
      if (window.location.hash === "#wordpress") setShowConnection(true);
    }
    followLink();
    window.addEventListener("hashchange", followLink);
    return () => window.removeEventListener("hashchange", followLink);
  }, []);
  useEffect(() => {
    if (showConnection) document.getElementById("wordpress")?.scrollIntoView();
  }, [showConnection]);
  useEffect(() => {
    if (proposal) document.getElementById("proposal")?.scrollIntoView();
  }, [proposal]);
  useEffect(() => {
    if (reportOpen && window.location.hash === "#full-report") document.getElementById("full-report")?.scrollIntoView();
  }, [reportOpen]);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [wp, setWp] = useState({ siteUrl: me.websiteUrl ?? "", username: "", applicationPassword: "" });
  const guard = useGuard((m) => { setMsg(m); if (m) setOk(null); });

  useEffect(() => {
    if (!printSummary) return;
    const clear = () => setPrintSummary(null);
    window.addEventListener("afterprint", clear);
    const frame = requestAnimationFrame(() => window.print());
    return () => { cancelAnimationFrame(frame); window.removeEventListener("afterprint", clear); };
  }, [printSummary]);

  const printAudit = () => guard(async () => {
    if (!open) return;
    const snapshot = open;
    setBusy("print");
    try {
      const profile = await api<AuditPrintProfile>("/organization/profile");
      setPrintSummary({ audit: snapshot.audit, findings: snapshot.findings, profile });
    } finally { setBusy(null); }
  });

  const load = useCallback(async () => { setAudits(await api<Audit[]>("/audits")); setChanges(await api<ChangeRecord[]>("/remediations")); }, []);
  useEffect(() => {
    // First visit after signup (/audits?first=1): run the first audit of the org website right away.
    const first = new URLSearchParams(window.location.search).get("first") === "1";
    void guard(async () => {
      const list = await api<Audit[]>("/audits");
      setAudits(list);
      if (first && list.length === 0 && canWrite) {
        window.history.replaceState(null, "", "/audits");
        await run();
      } else if (list[0]) {
        // Open the latest results straight away: the journey continues from what they last saw.
        const r = await api<{ findings: Finding[] }>(`/audits/${list[0].id}`);
        setOpen({ audit: list[0], findings: r.findings, fresh: false });
      }
    });
    api<ChangeRecord[]>("/remediations").then(setChanges).catch(() => undefined);
    api<Capabilities>("/organization/capabilities").then(async (caps) => {
      setConn(caps.connections.wordpress ? await api<Connection>("/connections/wordpress") : null);
    }).catch(() => setConn(null));
    // Initial load is intentionally performed once.
  }, []);

  const show = (a: Audit) => guard(async () => {
    const r = await api<{ findings: Finding[] }>(`/audits/${a.id}`);
    setOpen({ audit: a, findings: r.findings, fresh: false });
  });
  const run = () => guard(async () => {
    setBusy("run");
    try {
      const r = await api<Audit & { findings: Finding[] }>("/audits", { method: "POST", body: {} });
      setOpen({ audit: r, findings: r.findings, fresh: true });
      await load();
    } finally { setBusy(null); }
  });
  const saveSite = () => guard(async () => {
    setBusy("site");
    try {
      const r = await api<{ websiteUrl: string }>("/organization/profile", { method: "PATCH", body: { websiteUrl: siteInput } });
      setWebsite(r.websiteUrl); setSiteInput(r.websiteUrl); setEditSite(false);
      setOk("Website saved. Audits and full reports now check this address.");
    } finally { setBusy(null); }
  });
  const connect = () => guard(async () => {
    setBusy("connect"); setConnectionError(null);
    try {
      const c = await api<Connection>("/connections/wordpress", { method: "POST", body: wp });
      setConn(c); setOk("WordPress is connected. Structured-data fixes can now be applied directly.");
      setWp({ siteUrl: c.siteUrl, username: "", applicationPassword: "" });
      if (pendingFinding) { await review(pendingFinding); setPendingFinding(null); }
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Could not connect to WordPress.");
    } finally { setBusy(null); }
  });
  const disconnect = () => guard(async () => {
    if (!window.confirm("Disconnect WordPress? SEctOr will delete its copy of the application password. You can connect again later.")) return;
    setBusy("disconnect");
    try {
      await api("/connections/wordpress", { method: "DELETE" });
      setConn(null); setOk("WordPress is disconnected. Also delete the SEctOr application password in WordPress under Users, Profile, Application Passwords.");
    } finally { setBusy(null); }
  });
  const review = (f: Finding) => guard(async () => {
    const p = await api<{ siteUrl: string; previous: unknown; jsonLd: unknown; approvalToken: string }>(`/findings/${f.id}/proposal`);
    setProposal({ id: f.id, ...p });
  });
  const fix = (f: Finding, manual = false) => guard(async () => {
    setBusy(f.id);
    try {
      const o = await api<Outcome>(`/findings/${f.id}/remediate`, { method: "POST", body: { mode: manual ? "manual" : "apply", approvalToken: proposal?.approvalToken } });
      setProposal(null);
      setOutcome((s) => ({ ...s, [f.id]: o }));
      await load();
    } finally { setBusy(null); }
  });

  function fixFor(f: Finding) {
    const o = outcome[f.id];
    if (o?.mode === "applied") {
      return <div><p className="notice notice-ok"><span>{o.status === "restored" ? "Previous plugin value restored. Check your public page after refreshing any cache." : o.status === "verified" ? "Change saved and structured data detected on re-check." : "Change saved; public verification is incomplete. Check your site before applying anything else."}</span></p>{canWrite && o.remediationLogId && o.status !== "restored" && <button className="btn-link" onClick={() => { if (window.confirm(`Restore the previous Sector-managed schema on ${conn?.siteUrl}? This replaces the change just applied.`)) void guard(async () => { await api(`/remediations/${o.remediationLogId}/restore`, { method: "POST", body: { confirm: true } }); setOutcome((s) => ({ ...s, [f.id]: { ...o, status: "restored" } })); }); }}>Restore previous schema</button>}</div>;
    }
    if (!canWrite || f.passed) return null;
    const steps = o?.mode === "manual" ? o.package : null;
    return <div className="stack-2">
      {steps && <><p className="finding-title">{steps.title}</p><ol className="finding-steps">{steps.steps.map(step => <li key={step}>{step}</li>)}</ol></>}
      <div className="actions">
        {steps
          ? <button type="button" className="btn btn-quiet" disabled={busy === "run"} onClick={() => void run()}>Recheck my website</button>
          : <button type="button" className="btn btn-quiet" disabled={busy === f.id} onClick={() => void fix(f, true)}>Show manual steps</button>}
        {canFixLive && f.checkId === "schema" && <button type="button" className="btn" onClick={() => {
          if (conn) { void review(f); return; }
          setPendingFinding(f); setWp(w => ({ ...w, siteUrl: website ?? "" })); setShowConnection(true);
          document.getElementById("wordpress")?.scrollIntoView();
        }}>Apply with WordPress</button>}
      </div>
    </div>;
  }

  return (
    <>
      <JourneySteps current={open ? 4 : 3} />
      <PageHead title="Your website">Check your website, see what needs attention, and fix it.</PageHead>
      {meHas(me, "full_report") && <p className="small"><Link href="/impact">Impact & donor reports →</Link></p>}
      <Message text={msg} />
      <Message text={ok} tone="ok" />
      {proposal && <Section title="Review this website change" id="proposal">
        <p>Target: <strong>{proposal.siteUrl}</strong>. Only the schema managed by the Sector Companion plugin will change. This does not guarantee search rankings.</p>
        <details><summary>Previous value</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(proposal.previous, null, 2)}</pre></details>
        <details open><summary>Proposed organization details</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(proposal.jsonLd, null, 2)}</pre></details>
        <p className="small">The previous plugin value is recorded for restoration. Check for existing schema from SEO plugins before approving.</p>
        <div className="actions"><button className="btn" disabled={busy === proposal.id} onClick={() => { const f = open?.findings.find((x) => x.id === proposal.id); if (f) void fix(f); }}>Approve and apply this change</button><button className="btn-link" onClick={() => setProposal(null)}>Cancel</button></div>
      </Section>}

      {open && (
        <Section title="Results" id="results">

          <AuditSummary
            url={open.audit.url}
            audited={when(open.audit.createdAt)}
            score={open.audit.score}
            items={open.findings}
            fresh={open.fresh}
          />
          <div className="report-export"><p className="small">Share this snapshot and a prioritized action plan with your team.</p><button type="button" className="btn btn-quiet" disabled={busy === "print"} onClick={() => void printAudit()}>{busy === "print" ? "Preparing summary…" : "Print / Save summary as PDF"}</button></div>
          <RenderCaveat />
          <div style={{ marginTop: "var(--s-6)" }}>
            <AuditMap
              items={open.findings}
              fix={fixFor}
              autoFix={!!conn}
              proposed={website ? { organizationName: me.organizationName, siteUrl: website } : undefined}
              level={3}
              layout="columns"
            />
          </div>
          {(() => {
            // The funder trust check, compared with the check before this one (tracked month to month).
            const index = audits.findIndex((a) => a.id === open.audit.id);
            const signals = audits[index]?.funderTrust ?? open.audit.funderTrust;
            const previous = audits.slice(index + 1).find((a) => a.funderTrust)?.funderTrust ?? null;
            return signals ? <FunderTrust signals={signals} previous={previous} level={3} /> : null;
          })()}
        </Section>
      )}

      {canWrite && (
        <Section title="Run an audit" id="run">
          {editSite ? (
            <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void saveSite(); }}>
              <input className="input" inputMode="url" aria-label="Your website address" placeholder="yourorganization.org" value={siteInput} onChange={(e) => setSiteInput(e.target.value)} required />
              <button type="submit" className="btn" disabled={busy === "site"}>{busy === "site" ? "Saving…" : "Save website"}</button>
              {website && <button type="button" className="btn-link" onClick={() => { setEditSite(false); setSiteInput(website); }}>Cancel</button>}
              {website && <p className="small prose" style={{ width: "100%" }}>Changing your website means verifying it again before the next full report.</p>}
            </form>
          ) : (
            <>
              <p className="prose" style={{ overflowWrap: "anywhere" }}>Your website: <strong>{website}</strong> <button type="button" className="btn-link" onClick={() => setEditSite(true)}>Change</button></p>
              <div className="actions"><button type="button" className="btn" disabled={busy === "run"} onClick={() => void run()}>{busy === "run" ? "Running audit…" : "Run audit"}</button></div>
            </>
          )}
        </Section>
      )}

      {meHas(me, "full_report") && <details className="workspace-disclosure" open={reportOpen} onToggle={event => setReportOpen(event.currentTarget.open)}>
        <summary>Full website report</summary>
        {reportOpen && <FullReport key={website} me={me} website={website} connectedSite={conn?.siteUrl} />}
      </details>}

      {!meHas(me, "full_report") && <FullReport me={me} website={website} />}
      {meHas(me, "full_report") && <ResearchReports me={me} />}

      <Section title="Website change history" id="changes">
        {changes.length === 0 ? <p className="muted">Approved changes and their verification outcomes appear here.</p> : <ul className="rows">{changes.map((change) => <li key={change.id} style={{ flexWrap: "wrap" }}><div className="row-main"><p>{change.status.replaceAll("_", " ")} · {when(change.createdAt)}</p><p className="small">{change.payload?.siteUrl ?? "Website change"} · {change.detail}</p></div>{canWrite && ["verified", "applied_unverified"].includes(change.status) && <button className="btn-link" onClick={() => { if (window.confirm(`Restore the previous Sector-managed schema on ${change.payload?.siteUrl}?`)) void guard(async () => { await api(`/remediations/${change.id}/restore`, { method: "POST", body: { confirm: true } }); setOk("Previous plugin value restored. Check the public page after refreshing cache."); await load(); }); }}>Restore previous schema</button>}</li>)}</ul>}
      </Section>

      <Section title="History" id="history">
        {audits.length === 0 ? <p className="muted">No audits yet.</p> : (
          <ul className="rows">
            {audits.map((a) => (
              <li key={a.id}>
                <span className="row-main"><RowScore value={a.score} /> <span style={{ marginLeft: "var(--s-3)" }}>{a.url}</span><br /><span className="small">{when(a.createdAt)}</span></span>
                <button type="button" className="btn-link" onClick={() => show(a)}>View findings</button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {(conn || showConnection) && <Section title="WordPress connection" id="wordpress">
        <div className="card">
          <div className="card-head">
            <p className="finding-title" style={{ overflowWrap: "anywhere" }}>{conn?.siteUrl ?? website ?? "No website saved"}</p>
            <p className="small">{conn ? "Connected" : "Not connected"}</p>
          </div>
          <p className="muted prose" style={{ marginTop: "var(--s-2)" }}>
            {!canFixLive
              ? `${planRequiredMessage("wordpress_fix")} Manual fix steps for each finding stay available on every plan.`
              : conn
              ? "Structured-data fixes are applied directly to this site and re-checked."
              : "Connecting lets SEctOr apply the structured-data fix to your site and re-check it."}
          </p>
          <AccessRecord />
          {canWrite && canFixLive && (
            <form style={{ marginTop: "var(--s-5)", maxWidth: 480 }} onSubmit={(e) => { e.preventDefault(); void connect(); }}>
              <p className="small prose" style={{ marginBottom: "var(--s-4)" }}>
                <a href="/sector-companion.zip" download>Download SEctOr Companion</a>. In WordPress, open Plugins, then Add Plugin, then Upload Plugin, upload the ZIP and activate it. Then add a new user
                with the SEctOr Connector role, sign in as that user, open Users, then Profile, then Application Passwords,
                and create one named SEctOr. Do not use an administrator account. Your password is stored encrypted and never shown again.
              </p>
              <Field label="Site address"><input className="input" inputMode="url" value={wp.siteUrl} onChange={(e) => setWp({ ...wp, siteUrl: e.target.value })} required /></Field>
              <Field label="WordPress username"><input className="input" autoComplete="off" value={wp.username} onChange={(e) => setWp({ ...wp, username: e.target.value })} required /></Field>
              <Message text={connectionError} />
              <Field label="Application password"><input className="input" type="password" autoComplete="off" value={wp.applicationPassword} onChange={(e) => setWp({ ...wp, applicationPassword: e.target.value })} required /></Field>
              <div className="actions"><button type="submit" className="btn" disabled={busy === "connect"}>{busy === "connect" ? "Checking connection…" : conn ? "Reconnect WordPress" : "Connect WordPress"}</button></div>
              <p className="small" style={{ marginTop: "var(--s-3)" }}>Connecting does not apply a fix. You choose the fix from the findings on this page.</p>
            </form>
          )}
          {canWrite && conn && (
            <div className="actions" style={{ marginTop: "var(--s-4)" }}>
              <button type="button" className="btn btn-quiet" onClick={() => void disconnect()} disabled={busy === "disconnect"}>
                {busy === "disconnect" ? "Disconnecting…" : "Disconnect WordPress"}
              </button>
            </div>
          )}
        </div>
      </Section>}
      {printSummary && <AuditPrintSummary organizationName={me.organizationName} {...printSummary} />}
    </>
  );
}

export default function AuditsPage() {
  return <AppShell>{(me) => <Audits me={me} />}</AppShell>;
}
