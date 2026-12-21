"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "../../../lib/api";
import { AppShell, Message, PageHead, RowScore, Section, useGuard } from "../../../lib/ui";

// Platform-admin panel: every NGO, ranked. Not linked from the app's navigation; the API answers
// 404 to anyone without the platform-admin grant, and this page then says it is not available.

type SignalKey = "website" | "impact" | "posting";
interface Component { score: number; level: number; trend: number | null }
export interface RankedNgo {
  rank: number; organizationId: string; name: string; score: number | null; coverage: number; thinData: boolean;
  components: Partial<Record<SignalKey, Component>>; missing: SignalKey[];
  facts: { latestWebsiteScore: number | null; websiteChange: number | null; postsPerMonth: number; postsChange: number | null; impactMonthsReported: number; impactGrowth: number | null };
  plan: string; orgType: string | null; websiteUrl: string | null;
}
interface ListResponse {
  generatedAt: string; impactAvailable: boolean; total: number; ngos: RankedNgo[];
  config: { weights: Record<SignalKey, number>; windowDays: number };
}

const signed = (n: number | null, unit = "") => (n === null ? "—" : `${n > 0 ? "+" : ""}${n}${unit}`);

function Ranking() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [hidden, setHidden] = useState(false);
  const [shortlistOnly, setShortlistOnly] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const guard = useGuard(setMsg, (e: ApiError) => { if (e.status === 404) { setHidden(true); return true; } return false; });

  useEffect(() => {
    void guard(async () => setData(await api<ListResponse>(`/admin/ngos?limit=500&includeThin=${shortlistOnly ? "false" : "true"}`)));
  }, [guard, shortlistOnly]);

  if (hidden) return <><PageHead title="Not available" /><p className="muted prose">This page is only for SEctOr platform admins.</p><Link href="/dashboard">Return to Home</Link></>;

  return (
    <>
      <PageHead title="NGO ranking">
        Every NGO on SEctOr, ranked by website score, impact reporting and posting over the last {data?.config.windowDays ?? 90} days.
        NGOs that are improving fastest rise to the top. The top of this list is the CSR shortlist; due diligence is still a human step.
      </PageHead>
      <Message text={msg} />
      {data && (
        <Section title={`${data.total} organizations`}>
          <p className="small prose">
            Weights: website {Math.round(data.config.weights.website * 100)}%, impact {Math.round(data.config.weights.impact * 100)}%, posting {Math.round(data.config.weights.posting * 100)}%.
            {!data.impactAvailable && " Impact data is not recorded yet, so scores use website and posting only."}
            {" "}Posting counts content exported from the SEctOr calendar, not posts confirmed live.
          </p>
          <label className="small"><input type="checkbox" checked={shortlistOnly} onChange={(e) => setShortlistOnly(e.target.checked)} /> Shortlist only (hide NGOs with too little data)</label>
          <div style={{ overflowX: "auto" }}>
            <table className="matrix-table" aria-label="NGO ranking">
              <thead><tr><th>#</th><th>NGO</th><th>Score</th><th>Website</th><th>Change</th><th>Posts / month</th><th>Impact months</th><th>Plan</th></tr></thead>
              <tbody>
                {data.ngos.map((n) => (
                  <tr key={n.organizationId}>
                    <td>{n.rank}</td>
                    <td><Link href={`/admin/ngos/${n.organizationId}`}>{n.name}</Link>{n.thinData && <span className="small muted"> · too little data</span>}</td>
                    <td><RowScore value={n.score} /></td>
                    <td>{n.facts.latestWebsiteScore ?? "—"}</td>
                    <td>{signed(n.facts.websiteChange)}</td>
                    <td>{n.facts.postsPerMonth} <span className="small muted">{signed(n.facts.postsChange)}</span></td>
                    <td>{n.facts.impactMonthsReported || "—"}</td>
                    <td>{n.plan}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">Generated {new Date(data.generatedAt).toLocaleString()}.</p>
        </Section>
      )}
    </>
  );
}

export default function AdminNgosPage() {
  return <AppShell>{() => <Ranking />}</AppShell>;
}
