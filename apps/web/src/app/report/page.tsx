"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { AppShell, FunderTrust, Message, PageHead, PlanLocked, Section, useGuard, type Me, type TrustSignalLike, meHas } from "../../lib/ui";
import { checkCopy } from "../../lib/checks";

// The shareable visibility report: monthly on Growth, and a funder-ready quarterly version on Pro
// (pricing handoff, 20 Dec 2026). Built from your own saved checks and drafts. Print or save it as
// a PDF to share with your board or funders.

interface Report {
  organizationName: string;
  period: "month" | "quarter";
  from: string; to: string; generatedAt: string;
  website: string | null;
  score: {
    latest: { score: number; at: string } | null;
    start: { score: number; at: string } | null;
    history: { score: number; at: string }[];
    checksPassed: number; checksTotal: number; toFix: string[];
  };
  funderTrust: { latest: TrustSignalLike[] | null; start: TrustSignalLike[] | null };
  content: { postsDrafted: number; postsApproved: number; emailCampaignsDrafted: number; emailCampaignsApproved: number; emailDraftsInTool: number };
  registration: { panNumber: string | null; section12ANumber: string | null; section80GNumber: string | null; fcraRegistrationNo: string | null; fcraConfirmed: boolean } | null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const lastDay = (iso: string) => day(new Date(new Date(iso).getTime() - 1).toISOString());

function VisibilityReport({ me }: { me: Me }) {
  const quarterly = meHas(me, "funder_report");
  const [period, setPeriod] = useState<"month" | "quarter">("month");
  const [report, setReport] = useState<Report | null>(null), [message, setMessage] = useState<string | null>(null);
  const guard = useGuard(setMessage);
  const load = useCallback(async (p: "month" | "quarter") => { setReport(null); setReport(await api<Report>(`/visibility-report?period=${p}`)); }, []);
  useEffect(() => { void guard(() => load(period)); }, [guard, load, period]);

  const r = report;
  const change = r?.score.latest && r.score.start ? r.score.latest.score - r.score.start.score : null;
  return (
    <>
      <div className="workspace-page-head no-print">
        <PageHead title="Visibility report">A report on your score, fixes and posts that you can share with your board or funders.</PageHead>
        <div className="actions">
          {quarterly && (
            <div className="segmented-control" aria-label="Report period">
              <button type="button" aria-pressed={period === "month"} onClick={() => setPeriod("month")}>This month</button>
              <button type="button" aria-pressed={period === "quarter"} onClick={() => setPeriod("quarter")}>This quarter</button>
            </div>
          )}
          <button type="button" className="btn" disabled={!r} onClick={() => window.print()}>Print or save as PDF</button>
        </div>
      </div>
      <Message text={message} />
      {!r ? <p className="workspace-loading" role="status">Building your report…</p> : (
        <article className="visibility-report">
          <header>
            <p className="eyebrow">{r.period === "quarter" ? "Funder-ready visibility report" : "Monthly visibility report"}</p>
            <h2>{r.organizationName}</h2>
            <p className="small muted">{day(r.from)} to {lastDay(r.to)}{r.website ? ` · ${r.website}` : ""}</p>
          </header>

          <Section title="Search and AI visibility score">
            {r.score.latest ? (
              <>
                <p className="report-score"><strong>{r.score.latest.score}</strong> / 100</p>
                <p className="prose">
                  {change === null ? "This is the first score on record for this period." : change > 0 ? `Up ${change} points from ${r.score.start!.score} on ${day(r.score.start!.at)}.` : change < 0 ? `Down ${-change} points from ${r.score.start!.score} on ${day(r.score.start!.at)}.` : `The same as on ${day(r.score.start!.at)}.`}
                  {" "}{r.score.checksPassed} of {r.score.checksTotal} checks pass.
                </p>
                {r.score.toFix.length > 0 && <p className="small">Still to fix: {r.score.toFix.map((id) => checkCopy(id).title).join("; ")}.</p>}
              </>
            ) : <p className="muted">No website check was saved in this period yet. Paid plans get a fresh score each billing month.</p>}
          </Section>

          {r.funderTrust.latest && <FunderTrust signals={r.funderTrust.latest} previous={r.funderTrust.start} level={3} />}

          <Section title="Posts and email campaigns">
            <ul className="rows">
              <li><div className="row-main"><strong>{r.content.postsApproved} posts approved</strong><p className="small">{r.content.postsDrafted} drafted in this period</p></div></li>
              <li><div className="row-main"><strong>{r.content.emailCampaignsApproved} email campaigns approved</strong><p className="small">{r.content.emailCampaignsDrafted} drafted, {r.content.emailDraftsInTool} sent to your email tool as drafts</p></div></li>
            </ul>
          </Section>

          {r.registration && (
            <Section title="Registration details">
              <ul className="rows">
                <li><div className="row-main"><strong>12A</strong><p className="small">{r.registration.section12ANumber ?? "Not given"}</p></div></li>
                <li><div className="row-main"><strong>80G</strong><p className="small">{r.registration.section80GNumber ?? "Not given"}</p></div></li>
                <li><div className="row-main"><strong>PAN</strong><p className="small">{r.registration.panNumber ?? "Not given"}</p></div></li>
                <li><div className="row-main"><strong>FCRA</strong><p className="small">{r.registration.fcraRegistrationNo ?? "Not given"}{r.registration.fcraConfirmed ? " · confirmed by SEctOr" : ""}</p></div></li>
              </ul>
              <p className="small muted">Entered by your NGO. SEctOr has not verified them, except FCRA where marked as confirmed.</p>
            </Section>
          )}

          <p className="small muted">Made by SEctOr on {day(r.generatedAt)} from your saved website checks and drafts. The score measures seven homepage checks; it is not proof of search rankings or donations.</p>
        </article>
      )}
    </>
  );
}

export default function ReportPage() {
  return <AppShell>{(me) => meHas(me, "monthly_report") ? <VisibilityReport me={me} /> : <PlanLocked feature="monthly_report" title="Visibility report" />}</AppShell>;
}
