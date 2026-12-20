"use client";
import Link from "next/link";

import { useEffect, useState, useCallback } from "react";
import { api } from "../../lib/api";
import { PlanReadiness } from "../../lib/plan-readiness";
import { AppShell, PageHead, Section, Message, useGuard, type Me, Mark, meHas } from "../../lib/ui";
import { normalizePlan, type Plan, type PlanLimits } from "@sector/shared/plans";
import { PlanRequestModal, formatInr, planCards, PriceNotice, usePlans, type PaidPlan } from "../../lib/plans-ui";
import { PaymentHistory } from "../../lib/checkout";

interface PlanDetails {
  organizationId: string;
  organizationName: string;
  plan: Plan;
  planName: string;
  limits: PlanLimits;
  contentAllowance: number;
  contentUsedThisMonth: number;
  emailCampaignAllowance: number;
  emailCampaignsUsedThisMonth: number;
  periodStart: string;
  resetDate: string;
}

function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

const NEXT_PLAN: Record<Plan, PaidPlan> = { free: "starter", starter: "growth", growth: "pro", pro: "pro" };

/** One monthly limit: what is used, when it resets, and the handoff's limit-reached message. */
function UsageMeter({ label, used, allowance, resetsOn, href, canWrite, onMoveUp }: { label: string; used: number; allowance: number; resetsOn: string; href: string; canWrite: boolean; onMoveUp: () => void }) {
  const atLimit = used >= allowance;
  const pct = Math.min(100, Math.round((used / allowance) * 100));
  return (
    <div className="card" style={{ marginBottom: "var(--s-4)" }}>
      <div className="card-head">
        <p className="finding-title" style={{ fontSize: "16px", margin: 0 }}>{label}</p>
        <span className={`status-pill ${atLimit ? "status-pill-attention" : "status-pill-pass"}`}>{used} of {allowance} used</span>
      </div>
      <div className="meter-container" style={{ marginTop: "var(--s-3)" }}>
        <div className="meter-track" role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={allowance}>
          <div className={`meter-fill ${atLimit ? "meter-fill-warning" : ""}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="meter-meta">
          <span><strong>{used}</strong> of <strong>{allowance}</strong> used this month</span>
          <span className="muted">Resets on {resetsOn}</span>
        </div>
      </div>
      {atLimit ? (
        <p className="prose small" style={{ color: "var(--ochre)", marginTop: "var(--s-3)" }}>
          You&apos;ve used this month&apos;s drafts. They reset on {resetsOn}, or move up a plan.
        </p>
      ) : (
        <p className="prose small muted" style={{ marginTop: "var(--s-3)" }}>Unused drafts do not roll over to next month.</p>
      )}
      <div style={{ display: "flex", gap: "var(--s-3)", marginTop: "var(--s-4)" }}>
        <Link href={canWrite && !atLimit ? href : "/content"} className="btn btn-quiet">{canWrite && !atLimit ? "Create a draft" : "Open Content Studio"}</Link>
        {atLimit && <button type="button" className="btn" onClick={onMoveUp}>Move up a plan</button>}
      </div>
    </div>
  );
}

function PlanView({ me }: { me: Me }) {
  const plans = usePlans(), { configs } = plans;
  const [data, setData] = useState<PlanDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [modalPlan, setModalPlan] = useState<PaidPlan | null>(null);
  const guard = useGuard(setMsg);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<PlanDetails>("/organization/plan"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void guard(loadPlan);
    // Initial plan load is intentionally performed once on mount
  }, []);

  const activePlan = data ? normalizePlan(data.plan) : normalizePlan(me.plan);
  const cards = planCards(plans);
  const card = cards.find((c) => c.id === activePlan)!;
  const resetsOn = data ? formatDate(data.resetDate) : "";
  const canWrite = me.role !== "viewer";

  return (
    <>
      <PageHead title="My plan & usage">See your plan, this month&apos;s drafts and what each plan includes.</PageHead>

      <PriceNotice plans={plans} />
      <Message text={msg} />
      {msg && <button className="btn btn-quiet" onClick={() => void guard(loadPlan)}>Retry plan details</button>}
      <nav className="plan-section-nav" aria-label="Plan sections"><a href="#current-plan">Current plan</a><a href="#allowance">This month&apos;s drafts</a><a href="#readiness">Workflow readiness</a><a href="#features">Compare plans</a></nav>

      {loading && <p className="muted" role="status">Loading plan details…</p>}

      {!loading && data && (
        <div style={{ maxWidth: "880px" }}>
          <Section title="Current plan" id="current-plan">
            <div className="card" style={{ marginBottom: "var(--s-4)" }}>
              <div className="card-head">
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--s-3)" }}>
                    <h2 style={{ fontSize: "22px", margin: 0, fontWeight: 600 }}>{data.planName}</h2>
                    {card.badge && <span className="chip chip-win" style={{ fontSize: "11px", padding: "1px 8px" }}>{card.badge}</span>}
                  </div>
                  <p className="small muted" style={{ marginTop: "var(--s-1)" }}>{card.audience}</p>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "16px", fontWeight: 600 }}>{card.price}</div>
                  {activePlan !== "free" && <span className="small muted" style={{ display: "block" }}>Plus 18% GST, by invoice</span>}
                </div>
              </div>
              <ul className="pricing-features" style={{ marginTop: "var(--s-3)" }}>
                {card.bullets.map((line) => <li key={line}><Mark passed /><span>{line}</span></li>)}
              </ul>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", marginTop: "var(--s-4)", paddingTop: "var(--s-3)", borderTop: "1px solid var(--line)", gap: "var(--s-3)" }}>
                <span className="small muted">
                  Plan active for <strong>{data.organizationName}</strong>. This billing month started on {formatDate(data.periodStart)}.
                </span>
                {activePlan !== "pro" && (
                  <button type="button" className="btn btn-quiet" onClick={() => setModalPlan(NEXT_PLAN[activePlan])}>Ask for an invoice to move up</button>
                )}
              </div>
            </div>
          </Section>

          <PaymentHistory />

          <Section title="This month's drafts" id="allowance">
            {!meHas(me, "social_posts") && !meHas(me, "email_campaigns") ? (
              <div className="card">
                <p className="prose small muted">
                  AI-drafted posts, email campaigns and the social media calendar start at {configs.growth.name}, with {configs.growth.limits.socialPosts} posts and {configs.growth.limits.emailCampaigns} email campaigns a month.
                </p>
                <div style={{ marginTop: "var(--s-4)" }}>
                  <button type="button" className="btn" onClick={() => setModalPlan("growth")}>
                    Choose {configs.growth.name}{plans.prices === "ready" && ` (₹${formatInr(configs.growth.monthlyPrice)} a month + GST)`}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {data.contentAllowance > 0 && (
                  <UsageMeter label="AI-drafted posts" used={data.contentUsedThisMonth} allowance={data.contentAllowance} resetsOn={resetsOn} href="/content?tab=create" canWrite={canWrite} onMoveUp={() => setModalPlan(NEXT_PLAN[activePlan])} />
                )}
                {data.emailCampaignAllowance > 0 && (
                  <UsageMeter label="AI-drafted email campaigns" used={data.emailCampaignsUsedThisMonth} allowance={data.emailCampaignAllowance} resetsOn={resetsOn} href="/content?tab=create&kind=email_campaign" canWrite={canWrite} onMoveUp={() => setModalPlan(NEXT_PLAN[activePlan])} />
                )}
              </>
            )}
          </Section>

          <PlanReadiness />

          <Section title="Compare plans" id="features">
            <div className="pricing-grid">
              {cards.map((c) => (
                <article key={c.id} className="pricing-card" data-featured={c.id === activePlan ? "" : undefined}>
                  <div className="pricing-card-top">
                    <div className="pricing-card-head">
                      <h3 className="pricing-plan-name">{c.title}{c.id === activePlan ? " (current)" : ""}</h3>
                    </div>
                    <p className="small"><strong>{c.price}</strong></p>
                    <ul className="pricing-features">
                      {c.bullets.map((line) => <li key={line}><Mark passed /><span>{line}</span></li>)}
                    </ul>
                  </div>
                </article>
              ))}
            </div>
            <p className="small muted" style={{ marginTop: "var(--s-3)" }}>
              Prices in rupees, plus 18% GST. Pay by invoice through NEFT, RTGS or UPI. No auto-renewal.
            </p>
          </Section>
        </div>
      )}

      {modalPlan && (
        <PlanRequestModal
          plan={modalPlan}
          onClose={() => setModalPlan(null)}
          initialOrgName={me.organizationName}
          initialUserName={me.name}
          initialEmail={me.email}
        />
      )}
    </>
  );
}

export default function PlanPage() {
  return (
    <AppShell>
      {(me) => <PlanView me={me} />}
    </AppShell>
  );
}
