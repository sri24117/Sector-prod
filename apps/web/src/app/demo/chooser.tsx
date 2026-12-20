"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@sector/shared/demo";
import type { Plan } from "@sector/shared/plans";
import { api, ApiError } from "../../lib/api";
import { Message } from "../../lib/ui";
import { formatInr, usePlans } from "../../lib/plans-ui";

const DESCRIPTIONS: Record<Plan, { title: string; body: string; test: string }> = {
  free: { title: "Understand your website.", body: "The visibility score, fix steps and funder trust check, with paid tools clearly locked.", test: "Check your score and explore the plan boundaries." },
  starter: { title: "Fix your website, month by month.", body: "A monthly score, the full fix list and the supported WordPress structured-data fix.", test: "Review the audit, website verification and WordPress setup." },
  growth: { title: "Post and reach out regularly.", body: "AI-drafted posts, email campaigns, consent, approvals, the social media calendar and a shareable report.", test: "Approve a draft, plan it on the calendar and open the visibility report." },
  pro: { title: "Report to CSR partners.", body: "Everything in Growth, plus peer NGO comparison and the quarterly funder-ready report.", test: "Compare your score with a peer and open the quarterly report." },
};

export function DemoChooser() {
  const router = useRouter(), { configs, prices } = usePlans();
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
      <div className="demo-plan-top"><h2>{account.label}</h2><span className="small muted">{account.plan === "free" ? "Always free" : prices === "ready" ? `₹${formatInr(configs[account.plan].monthlyPrice)} a month + GST` : null}</span></div>
      <h3>{DESCRIPTIONS[account.plan].title}</h3><p>{DESCRIPTIONS[account.plan].body}</p><p className="demo-test"><strong>Try this</strong>{DESCRIPTIONS[account.plan].test}</p>
      {failedPlan === account.plan && error && <div tabIndex={-1} ref={errorRef}><Message text={error} /></div>}
      <button className={`btn ${account.plan === "growth" ? "" : "btn-quiet"}`} onClick={() => void open(account)} disabled={busy !== null}>{busy === account.plan ? "Opening workspace…" : `Open ${account.label} demo`}<span aria-hidden="true">↗</span></button><span className="demo-email">{account.email}</span>
    </article>)}</div>
    <aside className="demo-disclosure"><strong>Real app. Fictional data. No automatic external actions.</strong><p>These use the same authentication and plan rules as other accounts. Saved scores and stories are samples. WordPress, email tools and AI need their own configuration; automatic social publishing and grant discovery remain upcoming.</p><p className="small">Manual login: use the account email above and <code>{DEMO_PASSWORD}</code>. <Link href="/login">Open login</Link> · <Link href="/pricing">Compare all plans</Link></p></aside>
  </main>;
}
