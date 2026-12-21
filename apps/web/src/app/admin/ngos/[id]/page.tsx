"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError } from "../../../../lib/api";
import { AppShell, Message, PageHead, RowScore, Section, useGuard, when } from "../../../../lib/ui";
import type { RankedNgo } from "../page";

interface Detail {
  organization: { id: string; name: string; plan: string; orgType: string | null; websiteUrl: string | null; createdAt: string };
  ranking: Omit<RankedNgo, "rank" | "plan" | "orgType" | "websiteUrl">;
  trends: { websiteScore: { at: string; score: number }[]; postsPerMonth: { month: string; count: number }[]; impact: { month: string; value: number }[] };
  reports: { id: string; siteUrl: string; status: string; createdAt: string; finishedAt: string | null }[];
  researchAudits: { id: string; status: string; overallScore: number | null; createdAt: string; releasedAt: string | null }[];
}

/** A plain line chart: values left to right in order, scaled to the given maximum. */
function TrendLine({ values, max, label }: { values: number[]; max: number; label: string }) {
  if (values.length === 0) return <p className="muted small">No data yet.</p>;
  const w = 320, h = 80, step = values.length > 1 ? w / (values.length - 1) : 0;
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(h - (Math.min(v, max) / (max || 1)) * h).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`-4 -4 ${w + 8} ${h + 8}`} width="100%" style={{ maxWidth: 360 }} role="img" aria-label={`${label}: ${values.join(", ")}`}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      {values.map((v, i) => <circle key={i} cx={i * step} cy={h - (Math.min(v, max) / (max || 1)) * h} r="3" fill="currentColor" />)}
    </svg>
  );
}

function NgoDetail({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const guard = useGuard(setMsg, (e: ApiError) => { if (e.status === 404) { setHidden(true); return true; } return false; });
  useEffect(() => { void guard(async () => setD(await api<Detail>(`/admin/ngos/${encodeURIComponent(id)}`))); }, [guard, id]);

  if (hidden) return <><PageHead title="Not available" /><p className="muted prose">This organization was not found, or this page is only for SEctOr platform admins.</p><Link href="/dashboard">Return to Home</Link></>;
  if (!d) return <Message text={msg} />;
  const r = d.ranking, posts = d.trends.postsPerMonth;
  return (
    <>
      <p className="small"><Link href="/admin/ngos">← All NGOs</Link></p>
      <PageHead title={d.organization.name}>
        {d.organization.orgType ?? "type not given"} · plan {d.organization.plan}
        {d.organization.websiteUrl && <> · {d.organization.websiteUrl}</>}
      </PageHead>
      <Message text={msg} />
      <Section title="Ranking score">
        <p><RowScore value={r.score} /> {r.thinData && <span className="small muted">Too little data to shortlist yet.</span>}</p>
        <ul className="rows">
          {(["website", "posting", "impact"] as const).map((k) => (
            <li key={k}><div className="row-main"><p>{k}</p><p className="small">{r.components[k] ? `${r.components[k]!.score} (level ${Math.round(r.components[k]!.level * 100)}, trend ${r.components[k]!.trend === null ? "not enough history" : Math.round(r.components[k]!.trend! * 100)})` : "no data"}</p></div></li>
          ))}
        </ul>
      </Section>
      <Section title="Website score over time">
        <TrendLine values={d.trends.websiteScore.map((p) => p.score)} max={100} label="Website score" />
        {d.trends.websiteScore.length > 0 && <p className="small muted">{d.trends.websiteScore.length} audits, latest {when(d.trends.websiteScore.at(-1)!.at)}.</p>}
      </Section>
      <Section title="Posts per month">
        <TrendLine values={posts.map((p) => p.count)} max={Math.max(1, ...posts.map((p) => p.count))} label="Posts per month" />
        {posts.length > 0 && <p className="small muted">{posts.map((p) => `${p.month}: ${p.count}`).join(" · ")}</p>}
      </Section>
      <Section title="Monthly impact">
        {d.trends.impact.length === 0
          ? <p className="muted small">Impact data is not recorded yet.</p>
          : <TrendLine values={d.trends.impact.map((p) => p.value)} max={Math.max(1, ...d.trends.impact.map((p) => p.value))} label="Monthly impact" />}
      </Section>
      <Section title="Latest reports">
        {d.reports.length === 0 && d.researchAudits.length === 0 ? <p className="muted">No reports yet.</p> : (
          <ul className="rows">
            {d.researchAudits.map((a) => <li key={a.id}><div className="row-main"><p>Research audit · {a.status.replaceAll("_", " ")}</p><p className="small">{when(a.createdAt)}{a.releasedAt ? ` · released ${when(a.releasedAt)}` : ""}</p></div><RowScore value={a.overallScore} /></li>)}
            {d.reports.map((x) => <li key={x.id}><div className="row-main"><p>Full report · {x.status}</p><p className="small">{x.siteUrl} · {when(x.createdAt)}</p></div></li>)}
          </ul>
        )}
      </Section>
    </>
  );
}

export default function AdminNgoPage() {
  const params = useParams<{ id: string }>();
  return <AppShell>{() => <NgoDetail id={params.id} />}</AppShell>;
}
