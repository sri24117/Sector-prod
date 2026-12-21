"use client";
import Link from "next/link";

// Slice 1 v1: see docs/plans/feature-spec-slice1-audit-funnel-v1.md.
// Calls apps/api's POST /audit directly. The API keeps only the audited address and time
// (a funnel event); the result itself is not saved until the visitor creates an account.
//
// Presentation (2026-10-27): the result is a summary card, then one card per finding with the
// highest-impact one open. One staggered reveal when a result lands; disclosures open in place.
// The free audit carries no organization name and no session, so the proposed schema block is
// shown on the signed-in result instead of here.

import { useState } from "react";
import { AuditMap, AuditSummary, FunderTrust, JourneySteps, Message, RenderCaveat, when, type FindingLike, type TrustSignalLike } from "../lib/ui";
import { track } from "../lib/api";

// speed is informational and not part of the score; older API builds may omit it.
interface AuditResult { url: string; score: number; runAt: string; checks: FindingLike[]; speed?: { responseMs: number; slow: boolean; detail: string }; funderTrust?: TrustSignalLike[] }

/** The free Visibility Check shows at most five fixes, biggest first (pricing handoff, section 4). */
const TOP_FIXES = 5;
type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; result: AuditResult };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export default function AuditForm() {
  const [url, setUrl] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setState({ status: "loading" });
    try {
      const res = await fetch(`${API_URL}/audit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setState({ status: "error", message: body?.message ?? "Could not run that audit. Check the address and try again." });
        return;
      }
      setState({ status: "done", result: (await res.json()) as AuditResult });
    } catch {
      setState({ status: "error", message: "Could not reach the audit service. Check your connection and try again." });
    }
  }

  // Connect-intent signal for the funnel (feature-spec-slice1): recorded, then the visitor
  // goes to signup with the audited site carried over.
  const signupFor = (r: AuditResult) => `/signup?url=${encodeURIComponent(r.url)}`;
  // One next step, chosen from what was found (product-direction 2026-12-19): never offer
  // the structured-data fix to a site that already has it.
  const nextStep = (r: AuditResult) => {
    const failing = r.checks.filter((c) => !c.passed);
    if (failing.some((c) => c.checkId === "schema")) return {
      title: "We can fix the biggest one for you",
      body: "On Starter, SEctOr adds your organization's details to your WordPress site in the standard format search engines read, then checks it worked. You also get the full report on up to 20 pages, with a to-do list for everything else.",
      cta: "Start with Starter",
    };
    if (failing.length) return {
      title: `See everything behind ${failing.length === 1 ? "this result" : `these ${failing.length} results`}`,
      body: "The full report checks up to 20 of your pages for search, speed, accessibility and sharing, and gives you a plain to-do list with who should do each fix and how long it takes.",
      cta: "Start with Starter",
    };
    return {
      title: "Your homepage passes every check",
      body: "Create a free account to keep your results and re-check whenever your website changes.",
      cta: "Create a free account",
    };
  };
  const fixLink = (r: AuditResult) => (
    <Link href={signupFor(r)} onClick={() => track("fix_clicked", r.url)}>Create an account to fix this</Link>
  );

  return (
    <div>
      <form onSubmit={handleSubmit} className="inline-form" aria-label="Run a free audit">
        <input
          className="input"
          type="text"
          inputMode="url"
          autoComplete="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="yourorganization.org"
          aria-label="Website address"
        />
        <button type="submit" className="btn" disabled={state.status === "loading"}>
          {state.status === "loading" ? "Running audit…" : "Run free audit"}
        </button>
      </form>
      <JourneySteps current={state.status === "done" ? 2 : 1} />

      <div aria-live="polite">
        {state.status === "error" && <div style={{ marginTop: "var(--s-5)" }}><Message text={state.message} /></div>}

        {state.status === "done" && (() => {
          const { result } = state;
          const failing = result.checks.filter((c) => !c.passed);
          const topFixes = [...failing].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).slice(0, TOP_FIXES);
          const shown = [...topFixes, ...result.checks.filter((c) => c.passed)];
          return (
            <div className="audit-result" style={{ marginTop: "var(--s-7)" }}>
              <AuditSummary
                url={result.url}
                audited={when(result.runAt)}
                score={result.score}
                items={result.checks}
                fresh
              />

              {result.speed && (
                <div style={{ marginTop: "var(--s-4)" }}>
                  <Message text={result.speed.detail} tone={result.speed.slow ? "attention" : "ok"} />
                </div>
              )}

              <RenderCaveat />

              <div style={{ marginTop: "var(--s-6)" }}>
                {topFixes.length > 0 && <h2 className="insight-title">Your top {topFixes.length} {topFixes.length === 1 ? "fix" : "fixes"}</h2>}
                <AuditMap items={shown} fix={() => fixLink(result)} />
              </div>

              {result.funderTrust && <FunderTrust signals={result.funderTrust} />}

              {(() => { const step = nextStep(result); return (
                <section className="card" aria-labelledby="next-step-h" style={{ marginTop: "var(--s-6)" }}>
                  <h2 id="next-step-h" className="insight-title">{step.title}</h2>
                  <p className="prose" style={{ marginTop: "var(--s-2)" }}>{step.body}</p>
                  <div className="actions" style={{ marginTop: "var(--s-4)" }}>
                    <Link className="btn" href={signupFor(result)} onClick={() => track("connect_cta_clicked", result.url)}>{step.cta}</Link>
                    {failing.length > 0 && <a className="btn btn-quiet" href="/sample-full-report.pdf" target="_blank" rel="noopener">See a sample report</a>}
                  </div>
                  <p className="small" style={{ marginTop: "var(--s-3)" }}>{failing.length ? "Creating an account takes about a minute. You pay only after we send a tax invoice." : "Takes about a minute."}</p>
                </section>
              ); })()}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
