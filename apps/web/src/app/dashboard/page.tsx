"use client";
import Link from "next/link";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { AppShell, RowScore, when, type FindingLike, type Me, meHas } from "../../lib/ui";
import { checkCopy, pointsFor } from "../../lib/checks";

interface NextStep { title: string; body: string; href: string; label: string }

/** Spec 2026-10-04 section 4: exactly one next action, chosen deterministically from real state. */
function nextStepFor(audits: Audit[], findings: FindingLike[] | null, connected: boolean, canFixLive: boolean): NextStep {
  if (audits.length === 0) return { title: "Check your website", body: "See what people can learn about your organization from your website.", href: "/audits#run", label: "Check your website" };
  const failing = (findings ?? []).filter((f) => !f.passed).sort((a, b) => pointsFor(b) - pointsFor(a));
  const schema = failing.find((f) => f.checkId === "schema");
  if (schema && !canFixLive) return { title: "Help people find your organization", body: "Share these steps with the person who looks after your website.", href: "/audits", label: "See the steps" };
  if (schema && !connected) return { title: "Add your organization details", body: "See how to add your details, or preview the change if you use WordPress.", href: "/audits#results", label: "Review fix options" };
  if (schema && connected) return { title: "Review your first website improvement", body: "Your WordPress site is connected. Check the website address and your organization’s details before approving the change.", href: "/audits", label: "Review the change" };
  const top = failing[0];
  if (top) return { title: `${checkCopy(top.checkId).title}`, body: `${checkCopy(top.checkId).effort}. The Website page shows the steps.`, href: "/audits", label: "Show me how" };
  return { title: "Re-check your site", body: "Every check passes. Sites change over time, so check yours again after an update to keep it that way.", href: "/audits#run", label: "Check again" };
}

function changeLine(audits: Audit[]): string {
  if (audits.length < 2) return "Your next check will show how the score has changed.";
  const [now, before] = audits as [Audit, Audit];
  const d = now.score - before.score;
  const date = new Date(before.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  if (d > 0) return `+${d} points increase since ${date}`;
  if (d < 0) return `${d} points since ${date}`;
  return `Score stable since ${date}`;
}

interface Audit { id: string; url: string; score: number; createdAt: string }

function Overview({ me }: { me: Me }) {
  const [audits, setAudits] = useState<Audit[] | null>(null);
  const [latest, setLatest] = useState<FindingLike[] | null>(null);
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
  }, []);

  const last = audits?.[0];
  const ready = !loadFailed && audits !== null && (!last || latest !== null);
  const step = ready ? nextStepFor(audits, latest, connected, meHas(me, "wordpress_fix")) : null;

  return (
    <div>
      <header className="workspace-page-head">
        <div>
          <h1 className="headline">Team home</h1>
          <p className="muted">{me.organizationName}</p>
        </div>
      </header>
      <div className="columns">
        <div>
          {loadFailed ? (
            <section className="card" role="alert">
              <p>We could not load your website check.</p>
              <button className="btn btn-quiet" onClick={loadAudits}>Try again</button>
            </section>
          ) : step ? (
            <section className="card next-step-card">
              <h2 className="section-heading">{step.title}</h2>
              <p className="prose">{step.body}</p>
              <div className="actions"><Link className="btn" href={step.href}>{step.label}</Link></div>
            </section>
          ) : <p role="status">Loading your website check…</p>}
          {ready && last && (
            <section className="card" style={{ marginTop: "var(--s-4)" }}>
              <h2 className="section-heading">Your latest website check</h2>
              <p>{last.url} · {when(last.createdAt)}</p>
              <p>Search visibility <RowScore value={last.score} /></p>
              <p className="muted">{changeLine(audits)}</p>
              <Link href="/audits#results">See results and earlier checks</Link>
            </section>
          )}
        </div>
        <section className="card" aria-labelledby="team-tasks" style={{ alignSelf: "start" }}>
          <h2 id="team-tasks" className="section-heading">Team tasks</h2>
          <ul className="rows">
            {meHas(me, "social_posts") && <li><Link href="/content">Work on posts and emails</Link></li>}
            {meHas(me, "social_calendar") && <li><Link href="/calendar">Plan what to share this month</Link></li>}
            {meHas(me, "monthly_report") && <li><Link href="/report">Get a report for your board</Link></li>}
            <li><Link href="/account">View your team and organization details</Link></li>
            <li><Link href="/plan">Check what your plan includes</Link></li>
          </ul>
        </section>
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
