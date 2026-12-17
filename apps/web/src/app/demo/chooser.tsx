"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@sector/shared/demo";
import { PLAN_PRICES, type Plan } from "@sector/shared/plans";
import { api, ApiError } from "../../lib/api";
import { Message } from "../../lib/ui";

const DESCRIPTIONS: Record<Plan, { title: string; body: string; test: string }> = {
  starter: { title: "Audit once. Fix with confidence.", body: "A full-site audit and the supported WordPress organization structured-data fix. No subscription or content tools.", test: "Review the audit, website verification and WordPress setup. Confirm content stays locked." },
  free: { title: "Understand your website.", body: "Audit findings and manual fix guidance, with paid tools clearly locked.", test: "Check your score and explore the plan boundaries." },
  growth: { title: "Turn findings into work.", body: "Content, consent, approvals, exports, calendar planning and website fixes.", test: "Approve a draft, download it and plan two channels." },
  pro: { title: "Plan your wider reach.", body: "Everything in Growth, plus an approved-draft handoff to your Postiz workspace.", test: "Explore campaigns and connect a dedicated Postiz workspace." },
  max: { title: "Review account readiness.", body: "Everything in Pro, plus FCRA-gated Ad Grants tools and sample alerts.", test: "Review the fictional alert and the live monitoring setup boundary." },
};

export function DemoChooser() {
  const router = useRouter();
  const [busy, setBusy] = useState<Plan | null>(null), [error, setError] = useState<string | null>(null);
  const [failedPlan, setFailedPlan] = useState<Plan | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  async function open(account: (typeof DEMO_ACCOUNTS)[number]) {
    if (busy) return;
    setBusy(account.plan); setError(null); setFailedPlan(null);
    try {
      await api("/auth/login", { method: "POST", body: { email: account.email, password: DEMO_PASSWORD }, signal: AbortSignal.timeout(15_000) });
      router.push("/plan"); router.refresh();
    } catch (cause) {
      setFailedPlan(account.plan);
      setError(cause instanceof ApiError && cause.status === 429 ? cause.message : cause instanceof ApiError && cause.status === 401 ? "These local accounts have not been prepared yet. Run pnpm demo:seed in the project folder, then try again." : "Could not open the demo. Check that the backend is running, then try again. Requests time out after 15 seconds.");
      setBusy(null);
    }
  }
  return <main className="page demo-page">
    <header className="demo-header"><Link className="wordmark" href="/">SEctOr</Link><span className="status-badge" data-tone="attention">Local demo only</span></header>
    <div className="demo-intro"><h1>Try every plan.<br /><span>Keep each workspace separate.</span></h1><p>Choose a fictional organization to explore its tools, limits and setup. Each account keeps its own drafts and calendar, so you can pick up where you left off.</p><nav className="demo-jump" aria-label="Choose a demo plan">{DEMO_ACCOUNTS.map((account) => <a key={account.plan} href={`#demo-${account.plan}`}>{account.label}<span aria-hidden="true">↓</span></a>)}</nav></div>
    <div className="demo-plans">{DEMO_ACCOUNTS.map((account) => <article id={`demo-${account.plan}`} className={`demo-plan ${account.plan === "growth" ? "demo-plan-featured" : ""}`} key={account.plan}>
      <div className="demo-plan-top"><h2>{account.label}</h2><span className="small muted">{account.plan === "free" ? "Always free" : account.plan === "starter" ? "₹1,999 once + GST" : `₹${PLAN_PRICES[account.plan].monthly!.toLocaleString("en-IN")} / month + GST`}</span></div>
      <h3>{DESCRIPTIONS[account.plan].title}</h3><p>{DESCRIPTIONS[account.plan].body}</p><p className="demo-test"><strong>Try this</strong>{DESCRIPTIONS[account.plan].test}</p>
      {failedPlan === account.plan && error && <div tabIndex={-1} ref={errorRef}><Message text={error} /></div>}
      <button className={`btn ${account.plan === "growth" ? "" : "btn-quiet"}`} onClick={() => void open(account)} disabled={busy !== null}>{busy === account.plan ? "Opening workspace…" : `Open ${account.label} demo`}<span aria-hidden="true">↗</span></button><span className="demo-email">{account.email}</span>
    </article>)}</div>
    <aside className="demo-disclosure"><strong>Real app. Fictional data. No automatic external actions.</strong><p>These use the same authentication and plan rules as other accounts. Saved scores, stories and Max alerts are samples. WordPress, email, AI and Postiz need their own configuration; automatic social publishing and grant discovery remain upcoming.</p><p className="small">Manual login: use the account email above and <code>{DEMO_PASSWORD}</code>. <Link href="/login">Open login</Link> · <Link href="/pricing">Compare all plans</Link></p></aside>
  </main>;
}
