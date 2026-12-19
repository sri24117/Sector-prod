"use client";
import Link from "next/link";

import { useEffect, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { AppShell, FindingList, Mark, RenderCaveat, RowScore, when, type FindingLike, type Me } from "../../lib/ui";
import { checkCopy, pointsFor } from "../../lib/checks";
import { hasFeature, normalizePlan, PLAN_NAMES } from "@sector/shared/plans";

interface NextStep { title: string; body: string; href: string; label: string }

/** Spec 2026-10-04 section 4: exactly one next action, chosen deterministically from real state. */
function nextStepFor(audits: Audit[], findings: FindingLike[] | null, connected: boolean, canFixLive: boolean): NextStep {
  if (audits.length === 0) return { title: "Run your first audit", body: "It takes a few seconds and shows exactly what to fix, in plain words.", href: "/audits#run", label: "Run your first audit" };
  const failing = (findings ?? []).filter((f) => !f.passed).sort((a, b) => pointsFor(b) - pointsFor(a));
  const schema = failing.find((f) => f.checkId === "schema");
  if (schema && !canFixLive) return { title: "Make your organization easier to understand", body: "Review the structured-data example and manual steps for your website. The supported WordPress structured-data fix is available on Starter.", href: "/audits", label: "Review the manual steps" };
  if (schema && !connected) return { title: "Connect WordPress for supported improvements", body: "Once connected, SEctOr adds the missing organization details to your site for you and re-checks it.", href: "/audits#wordpress", label: "Connect WordPress" };
  if (schema && connected) return { title: "Review your first website improvement", body: "Your WordPress site is connected. Review the target and organization details before approving the change.", href: "/audits", label: "Review the change" };
  const top = failing[0];
  if (top) return { title: `Fix: ${checkCopy(top.checkId).title} (+${pointsFor(top)} points)`, body: `${checkCopy(top.checkId).effort}. The Website page shows the steps.`, href: "/audits", label: "Show me how" };
  return { title: "Re-check your site", body: "Every check passes. Sites change over time, so run an audit now and then to keep it that way.", href: "/audits#run", label: "Run a new audit" };
}

function changeLine(audits: Audit[]): string {
  if (audits.length < 2) return "Run another audit to start tracking progress.";
  const [now, before] = audits as [Audit, Audit];
  const d = now.score - before.score;
  const date = new Date(before.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  if (d > 0) return `+${d} points increase since ${date}`;
  if (d < 0) return `${d} points since ${date}`;
  return `Score stable since ${date}`;
}

interface Audit { id: string; url: string; score: number; createdAt: string }
interface Alert { id: string; ruleId: string; message: string }

function Overview({ me }: { me: Me }) {
  const [audits, setAudits] = useState<Audit[] | null>(null);
  const [latest, setLatest] = useState<FindingLike[] | null>(null);
  const [alerts, setAlerts] = useState<Alert[] | "plan_required" | "fcra_required" | "unavailable" | null>(null);
  const [connected, setConnected] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // A failed load is shown as a failure with a retry, never as "no audits yet".
  const loadAudits = () => {
    setLoadFailed(false);
    api<Audit[]>("/audits").then(async (list) => {
      setAudits(list);
      if (list[0]) setLatest(((await api(`/audits/${list[0].id}`)) as { findings: FindingLike[] }).findings);
    }).catch(() => setLoadFailed(true));
  };

  useEffect(() => {
    loadAudits();
    api("/connections/wordpress").then(() => setConnected(true)).catch(() => setConnected(false));
    if (!hasFeature(me.plan, "ad_grants")) setAlerts("plan_required");
    else api<Alert[]>("/ad-grants/alerts").then(setAlerts)
      .catch((e) => setAlerts(e instanceof ApiError && e.status === 403 ? "fcra_required" : "unavailable"));
  }, []);

  const last = audits?.[0];
  const passedCount = latest?.filter((f) => f.passed).length ?? 0;
  const attention = latest?.filter((f) => !f.passed).length ?? 0;
  const totalChecks = (latest?.length && latest.length > 0) ? latest.length : 7;
  const planName = PLAN_NAMES[normalizePlan(me.plan)];
  const showContent = hasFeature(me.plan, "content");
  const showAds = hasFeature(me.plan, "ad_grants");

  return (
    <div>
      {/* Dashboard Page Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: "var(--s-4)", marginBottom: "var(--s-6)" }}>
        <div>
          <h1 className="headline">Overview</h1>
          <p className="muted prose" style={{ marginTop: "var(--s-2)", fontSize: "14.5px" }}>
            Welcome back, <strong>{me.name}</strong>. Here is how your website is doing and what to do next.
          </p>
        </div>
        <Link href="/audits#run" className="btn btn-quiet">
          Check my website again
        </Link>
      </div>

      {/* 4-Column Modular Metric Cards Row */}
      <div className={`metrics-grid metrics-grid-${2 + Number(showContent) + Number(showAds)}`}>
        {/* Metric 1: Featured Emerald Card - Overall Health Score */}
        <div className="metric-card metric-card-featured">
          <div className="metric-header">
            <span className="metric-title">Visibility score</span>
            <span className="metric-badge-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg></span>
          </div>
          <div className="metric-value-wrap">
            <span className="metric-value">{last ? last.score : "—"}</span>
            <span className="metric-unit">/ 100</span>
          </div>
          <div className="metric-footer">
            <span className="metric-trend-up">
              {audits && audits.length > 0 ? changeLine(audits) : "No audits yet"}
            </span>
          </div>
        </div>

        {/* Metric 2: Checks Passed */}
        <div className="metric-card">
          <div className="metric-header">
            <span className="metric-title">Search & AI checks</span>
            <span className="metric-badge-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span>
          </div>
          <div className="metric-value-wrap">
            <span className="metric-value">{last ? `${passedCount}/${totalChecks}` : "—"}</span>
          </div>
          <div className="metric-footer">
            {!last ? (
              <Link href="/audits#run" className="metric-attention">Run your first audit</Link>
            ) : !latest ? (
              <span className="muted">Loading results…</span>
            ) : attention > 0 ? (
              <span className="metric-attention">
                {attention} {attention === 1 ? "check needs" : "checks need"} attention
              </span>
            ) : (
              <span className="metric-trend-up">All {passedCount} checks pass</span>
            )}
          </div>
        </div>

        {/* Metric 3: Content (Growth and above only) */}
        {showContent && <div className="metric-card">
          <div className="metric-header">
            <span className="metric-title">Content Studio</span>
            <Link href="/plan" className="metric-badge-icon" title="View plan details" aria-label="View plan details"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z" /><path d="m13.5 6.5 3 3" /></svg></Link>
          </div>
          <div className="metric-value-wrap">
            <span className="metric-value metric-value-text">{planName}</span>
          </div>
          <div className="metric-footer">
            <span>Drafts need consent and approval</span>
          </div>
        </div>}

        {/* Metric 4: Ad Grants (Max only) */}
        {showAds && <div className="metric-card">
          <div className="metric-header">
            <span className="metric-title">Google Ad Grants</span>
            <Link href="/ad-grants" className="metric-badge-icon" title="Open Google Ad Grants" aria-label="Open Google Ad Grants"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17 9 11l4 4 8-8" /><path d="M15 7h6v6" /></svg></Link>
          </div>
          <div className="metric-value-wrap">
            <span className="metric-value metric-value-text">
              {alerts === "plan_required" ? "Max plan" : alerts === "fcra_required" ? "FCRA check" : alerts === "unavailable" ? "Unavailable" : Array.isArray(alerts) ? (alerts.length === 0 ? "No open alerts" : `${alerts.length} Alerts`) : "Checking…"}
            </span>
          </div>
          <div className="metric-footer">
            {typeof alerts === "string" ? (
              <span className="muted">{alerts === "plan_required" ? "Upgrade required" : alerts === "fcra_required" ? "Ops confirmation required" : "Could not load alerts"}</span>
            ) : Array.isArray(alerts) && alerts.length > 0 ? (
              <span className="metric-attention">Attention required</span>
            ) : (
              <span className="muted">{alerts === null ? "Loading records" : "Saved records · live API access required"}</span>
            )}
          </div>
        </div>}
      </div>

      {/* Main 2-Column Dashboard Body */}
      <div className="columns">
        {/* Left Column (Primary Tasks & Wins) */}
        <div>
          {loadFailed && (
            <div className="card" role="alert" style={{ marginBottom: "var(--s-6)" }}>
              <p className="notice notice-attention"><Mark passed={false} /><span>We could not load your website results. Check your connection, then try again.</span></p>
              <div className="actions" style={{ marginTop: "var(--s-3)" }}><button type="button" className="btn btn-quiet" onClick={loadAudits}>Try again</button></div>
            </div>
          )}
          {audits === null && !loadFailed && <p className="muted" role="status">Loading your results…</p>}

          {/* Next Action Priority Card */}
          {audits !== null && (audits.length === 0 || latest !== null) && (() => {
            const step = nextStepFor(audits, latest, connected, hasFeature(me.plan, "wordpress_fix"));
            return (
              <section
                className="card next-step-card"
                aria-labelledby="next-step-title"
                style={{ marginBottom: "var(--s-6)" }}
              >
                <div className="next-step-head">
                  <h2 className="next-step-title" id="next-step-title">
                    {step.title}
                  </h2>
                  {audits.length > 0 && <span className="chip chip-win">Biggest win</span>}
                </div>
                <p className="muted prose" style={{ marginTop: "var(--s-2)", fontSize: "13.5px" }}>
                  {step.body}
                </p>
                <div className="actions" style={{ marginTop: "var(--s-4)" }}>
                  <Link className="btn" href={step.href}>
                    {step.label}
                  </Link>
                </div>
              </section>
            );
          })()}

          {/* Latest Audit Overview Card */}
          {last && (
            <div className="card" style={{ marginBottom: "var(--s-6)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "var(--s-3)" }}>
                <div>
                  <h2 className="section-heading" style={{ fontSize: "17px" }}>Latest audit</h2>
                  <p className="small muted" style={{ marginTop: "2px" }}>
                    Domain: <strong>{last.url}</strong> · Audited {when(last.createdAt)}
                  </p>
                </div>
                <Link href="/audits" className="small" style={{ fontWeight: 600 }}>
                  See all results →
                </Link>
              </div>

              <RenderCaveat />

              <p className="prose" style={{ marginTop: "var(--s-4)", fontSize: "13.5px" }}>
                {attention === 0
                  ? "Every check passed on your latest audit."
                  : `${attention} ${attention === 1 ? "check needs" : "checks need"} attention. Start with the ones worth the most points below.`}
              </p>

              {latest && attention > 0 && (() => {
                const top = latest.filter((x) => !x.passed).sort((x, y) => pointsFor(y) - pointsFor(x)).slice(0, 3);
                return (
                  <div style={{ marginTop: "var(--s-5)", borderTop: "1px solid var(--line)", paddingTop: "var(--s-4)" }}>
                    <h3 style={{ fontSize: "15px", fontWeight: 600, marginBottom: "var(--s-3)", color: "var(--ink)" }}>
                      Fixes worth the most points
                    </h3>
                    <FindingList items={top} fix={() => <Link href="/audits">See how to fix this</Link>} />
                    {attention > 3 && (
                      <p style={{ marginTop: "var(--s-4)", fontSize: "13px" }}>
                        <Link href="/audits" style={{ fontWeight: 600 }}>
                          See all {attention} results →
                        </Link>
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Right Column (Score History & Organization At-A-Glance) */}
        <aside aria-label="At a glance" style={{ display: "flex", flexDirection: "column", gap: "var(--s-4)" }}>
          {/* Audit History Card */}
          <div className="card">
            <h2 className="section-heading" style={{ fontSize: "16px", marginBottom: "var(--s-3)" }}>
              Score history
            </h2>
            {audits && audits.length > 0 ? (
              <ul className="rows" style={{ margin: 0 }}>
                {audits.slice(0, 5).map((a) => (
                  <li key={a.id} style={{ padding: "var(--s-2) 0" }}>
                    <span className="row-main">
                      <span style={{ fontSize: "13px", fontWeight: 500 }}>{a.url}</span>
                      <br />
                      <span className="small muted">{when(a.createdAt)}</span>
                    </span>
                    <RowScore value={a.score} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">Scores appear here after your first audit.</p>
            )}
          </div>

          {/* Organization & Setup Summary Card */}
          <div className="card">
            <h2 className="section-heading" style={{ fontSize: "16px", marginBottom: "var(--s-3)" }}>
              Organization
            </h2>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--s-3)", fontSize: "13px" }}>
              <div>
                <span className="muted small" style={{ display: "block" }}>Organization</span>
                <strong>{me.organizationName}</strong>
              </div>
              <div>
                <span className="muted small" style={{ display: "block" }}>Website</span>
                <span>{me.websiteUrl || last?.url || "Not configured"}</span>
              </div>
              <div>
                <span className="muted small" style={{ display: "block" }}>Plan</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <strong>{planName}</strong>
                  <Link href="/plan" className="small" style={{ fontWeight: 600 }}>Change →</Link>
                </span>
              </div>
              <div>
                <span className="muted small" style={{ display: "block" }}>Your role</span>
                <span>{me.role.charAt(0).toUpperCase() + me.role.slice(1)}</span>
              </div>
            </div>
          </div>

          {/* Ad Grants Status Card (Max only) */}
          {showAds && <div className="card">
            <h2 className="section-heading" style={{ fontSize: "16px", marginBottom: "var(--s-2)" }}>
              Google Ad Grants
            </h2>
            <div style={{ fontSize: "13px" }}>
              {alerts === null && <p className="small muted">Checking compliance…</p>}
              {typeof alerts === "string" && (
                <p className="small muted">
                  {alerts === "plan_required" ? "Ad Grants is included in Max. FCRA confirmation and Google API access are also required." : alerts === "fcra_required" ? "Operations must confirm your FCRA registration before these tools are available." : "Could not load alert records. Try the Ad Grants page again."}
                </p>
              )}
              {Array.isArray(alerts) && alerts.length === 0 && (
                <p className="small notice-inline">
                  <Mark passed /> No open compliance alerts on record.
                </p>
              )}
              {Array.isArray(alerts) && alerts.length > 0 && (
                <p className="notice notice-attention" style={{ marginTop: "var(--s-2)" }}>
                  <Mark passed={false} />
                  <span>
                    <Link href="/ad-grants" style={{ fontWeight: 600 }}>
                      {alerts.length} open {alerts.length === 1 ? "alert" : "alerts"}
                    </Link>{" "}
                    need attention.
                  </span>
                </p>
              )}
            </div>
          </div>}
        </aside>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AppShell>
      {(me) => <Overview me={me} />}
    </AppShell>
  );
}
