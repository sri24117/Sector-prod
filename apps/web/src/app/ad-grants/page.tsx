"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../../lib/api";
import Link from "next/link";
import type { Capabilities } from "../../lib/capabilities";
import { hasFeature } from "@sector/shared/plans";
import { AppShell, Field, Mark, Message, PageHead, PlanLocked, Section, useGuard, type Me } from "../../lib/ui";

interface Alert { id: string; ruleId: string; metric: string; metricValue: string; threshold: string; message: string }

function AdGrants({ me }: { me: Me }) {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [cid, setCid] = useState("");
  const [caps, setCaps] = useState<Capabilities | null>(null);

  const guard = useGuard((m) => { setMsg(m); if (m) setOk(null); }, (e: ApiError) => {
    if (e.status === 403 && e.body?.error === "not_available") { setUnavailable(true); return true; }
    return false;
  });
  const load = useCallback(async () => {
    const capabilities = await api<Capabilities>("/organization/capabilities", { signal: AbortSignal.timeout(15_000) });
    setCaps(capabilities);
    if (!capabilities.adGrants.fcraConfirmed) { setUnavailable(true); return; }
    setAlerts(await api<Alert[]>("/ad-grants/alerts", { signal: AbortSignal.timeout(15_000) }));
  }, []);
  // Initial load is intentionally performed once.
  useEffect(() => { void guard(load); }, []);

  const act = (key: string, fn: () => Promise<void>) => guard(async () => { setBusy(key); try { await fn(); } finally { setBusy(null); } });

  if (unavailable) {
    return (
      <>
        <PageHead title="Ad Grants" />
        <div className="prose stack-3">
          <p>Google Ad Grants tools open once SEctOr has confirmed your organization&apos;s FCRA registration.</p>
          <p className="muted">Google only grants free ad budget to organizations that meet its nonprofit requirements, so this check comes first. SEctOr confirms it by checking your FCRA certificate.</p>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title="Ad Grants">Review saved compliance alerts and your account setup. SEctOr never changes your campaigns.</PageHead>
      <Message text={msg} />
      <Message text={ok} tone="ok" />
      {msg && <button className="btn btn-quiet" onClick={() => void guard(load)}>Retry Ad Grants status</button>}
      {!caps && !msg && <p className="muted" role="status">Checking account readiness…</p>}
      {caps && !caps.adGrants.liveMonitoring && <aside className="integration-notice" aria-label="Live monitoring status"><h2>Live monitoring is not enabled</h2><p>Your Pro plan includes access to these tools, but the Google Ads integration is still being prepared. Alerts below are saved records, not a new account check. Demo alerts use fictional data.</p><p>Account linking and live compliance checks will open after the integration is enabled. No Google Ads changes or spending happen here.</p><Link className="btn btn-quiet" href="/plan#readiness">Review workflow readiness</Link></aside>}

      <Section title="Stored compliance alerts" id="compliance">
        {alerts === null && !msg && caps?.adGrants.fcraConfirmed && <p className="muted" role="status">Loading stored alerts…</p>}
        {alerts?.length === 0 && <p className="notice"><span>{caps?.adGrants.liveMonitoring ? "No open stored alerts. Review your latest check before drawing conclusions." : "No stored alerts. Your live account health has not been checked."}</span></p>}
        {alerts && alerts.length > 0 && (
          <ul className="findings">
            {alerts.map((a) => (
              <li key={a.id}>
                <Mark passed={false} />
                <div className="finding-body">
                  <p className="finding-title">{a.message}</p>
                  <p className="finding-status" data-tone="attention">Needs attention</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {me.role !== "viewer" && caps?.adGrants.liveMonitoring && (
          <div className="actions">
            <button type="button" className="btn btn-quiet" disabled={busy === "run"} onClick={() => act("run", async () => {
              const r = await api<{ alerts: Alert[] }>("/ad-grants/compliance/run", { method: "POST" });
              setAlerts(r.alerts); setOk("Compliance check finished.");
            })}>{busy === "run" ? "Checking…" : "Check compliance now"}</button>
          </div>
        )}
      </Section>

      {me.role === "owner" && caps?.adGrants.liveMonitoring && (
        <Section title="Link your Google Ads account" id="link">
          <form style={{ maxWidth: 480 }} onSubmit={(e) => { e.preventDefault(); void act("link", async () => {
            const r = await api<{ nextSteps: string[] }>("/ad-grants/account", { method: "POST", body: { googleCustomerId: cid } });
            setOk(r.nextSteps.join(" "));
          }); }}>
            <Field label="Google Ads customer ID" hint="Ten digits, shown at the top of your Google Ads account, for example 123-456-7890.">
              <input className="input" inputMode="numeric" value={cid} onChange={(e) => setCid(e.target.value)} required />
            </Field>
            <div className="actions"><button type="submit" className="btn" disabled={busy === "link"}>{busy === "link" ? "Linking…" : "Link account"}</button></div>
          </form>
        </Section>
      )}
    </>
  );
}

export default function AdGrantsPage() {
  return <AppShell>{(me) => hasFeature(me.plan, "ad_grants") ? <AdGrants me={me} /> : <PlanLocked feature="ad_grants" title="Ad Grants" />}</AppShell>;
}
