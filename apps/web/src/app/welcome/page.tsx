"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "../../lib/api";
import { CHECKS, checkCopy } from "../../lib/checks";
import { Message, Score, Wordmark, type Me } from "../../lib/ui";

// Onboarding: straight from signup to a first score. One question at most (the website, if signup
// skipped it), then the audit runs by itself. POST /audits answers within 25 seconds.
interface Finding { checkId: string; passed: boolean; weight: number }
interface AuditResult { id: string; score: number; findings: Finding[] }

const PROGRESS = Object.values(CHECKS).map((c) => c.title);

function website(raw: string): string {
  const v = raw.trim();
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

export default function WelcomePage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [site, setSite] = useState(""), [step, setStep] = useState<"loading" | "site" | "auditing" | "done">("loading");
  const [error, setError] = useState<string | null>(null), [result, setResult] = useState<AuditResult | null>(null);
  const [tick, setTick] = useState(0);
  const started = useRef(false);

  const audit = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setStep("auditing"); setError(null); setTick(0);
    try {
      const r = await api<AuditResult>("/audits", { method: "POST", body: {}, signal: AbortSignal.timeout(45_000) });
      setResult(r); setStep("done");
    } catch (cause) {
      started.current = false;
      setError(cause instanceof ApiError ? cause.message : "The audit took too long. Check the address and try again.");
      setStep("site");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const who = await api<Me>("/auth/me");
        setMe(who); setSite(who.websiteUrl ?? "");
        if (who.readOnlyDemo || who.role === "viewer") { router.replace("/dashboard"); return; }
        const existing = await api<{ id: string; score: number }[]>("/audits");
        if (existing[0]) {
          const r = await api<{ findings: Finding[] }>(`/audits/${existing[0].id}`);
          setResult({ id: existing[0].id, score: existing[0].score, findings: r.findings }); setStep("done"); return;
        }
        if (who.websiteUrl) void audit(); else setStep("site");
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) router.replace("/login");
        else { setError("Could not reach SEctOr. Check your connection and refresh."); setStep("site"); }
      }
    })();
  }, [audit, router]);

  useEffect(() => {
    if (step !== "auditing") return;
    const timer = setInterval(() => setTick((t) => t + 1), 1500);
    return () => clearInterval(timer);
  }, [step]);

  async function saveAndAudit(event: React.FormEvent) {
    event.preventDefault();
    if (!site.trim() || step === "auditing") return;
    setError(null);
    try {
      await api("/organization/profile", { method: "PATCH", body: { websiteUrl: website(site) } });
      await audit();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not save the website. Try again.");
    }
  }

  const failing = (result?.findings ?? []).filter((f) => !f.passed).sort((a, b) => b.weight - a.weight).slice(0, 3);

  return <main className="page page-narrow welcome">
    <Wordmark />
    {step === "loading" && <p className="muted" role="status" style={{ marginTop: "var(--s-6)" }}>Getting your workspace ready…</p>}

    {step === "site" && <form className="card" onSubmit={saveAndAudit} style={{ marginTop: "var(--s-6)" }}>
      <h1 className="headline">Let&apos;s see how findable {me?.organizationName ?? "your organization"} is</h1>
      <p className="prose muted">Enter your website. The first audit takes under a minute.</p>
      <label className="field"><span className="field-label">Organization website</span>
        <input className="input" inputMode="url" value={site} onChange={(e) => setSite(e.target.value)} placeholder="yourorganization.org" autoComplete="url" required autoFocus />
      </label>
      <Message text={error} />
      <div className="actions"><button className="btn btn-block" type="submit">Run my first audit</button></div>
      <p className="small" style={{ marginTop: "var(--s-4)" }}><Link href="/dashboard">Skip for now</Link></p>
    </form>}

    {step === "auditing" && <section className="card" aria-live="polite" style={{ marginTop: "var(--s-6)" }}>
      <h1 className="headline">Checking {site.replace(/^https?:\/\//, "").replace(/\/$/, "")}</h1>
      <p className="prose">Looking at the seven things search engines and AI assistants rely on.</p>
      <p className="muted" role="status">{PROGRESS[tick % PROGRESS.length]}…</p>
      <div className="meter-track" aria-hidden="true"><div className="meter-fill" style={{ width: `${Math.min(95, 10 + tick * 6)}%`, transition: "width 1.5s linear" }} /></div>
    </section>}

    {step === "done" && result && <section style={{ marginTop: "var(--s-6)" }}>
      <h1 className="headline">Your first score</h1>
      <Score value={result.score} label="Visibility score" />
      {failing.length > 0 ? <>
        <h2 className="section-heading" style={{ marginTop: "var(--s-5)" }}>Fix these first</h2>
        <ol className="welcome-fixes">{failing.map((f) => <li key={f.checkId}><strong>{checkCopy(f.checkId).title}</strong> <span className="muted">(+{f.weight} points)</span><br /><span className="small">{checkCopy(f.checkId).why}</span></li>)}</ol>
      </> : <p className="prose">Every check passed. Your site is easy for search engines and AI assistants to read.</p>}
      <div className="actions">
        <Link className="btn" href="/audits">See every finding and how to fix it</Link>
        <Link className="btn btn-quiet" href="/plan">Have SEctOr fix it for you</Link>
      </div>
    </section>}
  </main>;
}
