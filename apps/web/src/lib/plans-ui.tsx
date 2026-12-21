"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DEFAULT_PLAN_CONFIGS, FULL_REPORT_TOTAL, PLANS, planPrice, plansFromResponse, type BillingCycle, type Plan, type PlanConfigs } from "@sector/shared/plans";
import { api } from "./api";
import { Mark } from "./ui";

// Plan cards for /pricing and the homepage. The words follow the pricing handoff (section 4,
// 20 Dec 2026), minus the Ad Grants items. Names, prices, the badge and every number come from
// the live plan table (GET /plans, the plan_configs table), so the page can never promise more
// than the app enforces (handoff section 6). A bullet whose limit is switched off is not shown.

export type PaidPlan = Exclude<Plan, "free">;
export const PAID_PLANS = PLANS.filter((p): p is PaidPlan => p !== "free");

export function formatInr(val: number): string {
  return val.toLocaleString("en-IN");
}

export type PriceStatus = "loading" | "ready" | "failed";
export interface LivePlans { configs: PlanConfigs; prices: PriceStatus; retry: () => void }

/**
 * The live plan table. Until `prices` is "ready", `configs` holds the built-in defaults: fine for plan
 * names and what a plan includes, but never show a price from it. Invoices use the live price.
 */
export function usePlans(): LivePlans {
  const [configs, setConfigs] = useState<PlanConfigs>(DEFAULT_PLAN_CONFIGS), [prices, setPrices] = useState<PriceStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setPrices("loading");
    api("/plans", { signal: AbortSignal.timeout(10_000) }).catch(() => null).then((body) => {
      if (!live) return;
      const next = plansFromResponse(body);
      if (next) setConfigs(next);
      setPrices(next ? "ready" : "failed");
    });
    return () => { live = false; };
  }, [attempt]);
  return { configs, prices, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

/** Shown once above any list of prices that could not be loaded. */
export function PriceNotice({ plans }: { plans: LivePlans }) {
  if (plans.prices !== "failed") return null;
  return <p className="notice notice-attention message" role="alert"><Mark passed={false} /><span>We couldn&apos;t load today&apos;s prices. You can still ask for an invoice, and we&apos;ll confirm the price before you pay. <button type="button" className="btn-link" onClick={plans.retry}>Try again</button></span></p>;
}
const unpriced = (prices: PriceStatus) => (prices === "loading" ? "Loading price…" : "Price on request");

export interface PlanCard {
  id: Plan;
  /** Card heading, e.g. "Free: Visibility Check". */
  title: string;
  badge: string | null;
  price: string;
  audience: string;
  bullets: string[];
  cta: string;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function planCards({ configs: c, prices }: Pick<LivePlans, "configs" | "prices">): PlanCard[] {
  const s = c.starter.limits, g = c.growth.limits, p = c.pro.limits;
  const price = (plan: PaidPlan) => prices !== "ready" ? unpriced(prices) : `₹${formatInr(c[plan].monthlyPrice)} a month or ₹${formatInr(c[plan].annualPrice)} a year`;
  const only = (on: boolean, line: string) => (on ? [line] : []);
  return [
    {
      id: "free", title: `Free: ${c.free.name}`, badge: c.free.badge, price: `₹${formatInr(c.free.monthlyPrice)}`,
      audience: "See how Google, AI assistants and funders see you today.",
      bullets: ["Your search health and AI visibility score out of 100", "Your top 5 fixes, in plain steps", "Funder trust check"],
      cta: "Check my website",
    },
    {
      id: "starter", title: c.starter.name, badge: c.starter.badge, price: price("starter"),
      audience: "For NGOs taking their first step online.",
      bullets: [
        ...only(s.scoreRefresh === "monthly", "Monthly search and AI visibility score"),
        "Step-by-step fix list your web person can follow",
        ...only(s.fullReport && FULL_REPORT_TOTAL.starter !== null, `${FULL_REPORT_TOTAL.starter} full website reports in total, not per month`),
        "Funder trust check, tracked month to month",
        `${count(s.websites, "website", "websites")}, ${count(s.teamMembers, "team member", "team members")}`,
      ],
      cta: "Start with Starter",
    },
    {
      id: "growth", title: c.growth.name, badge: c.growth.badge, price: price("growth"),
      audience: "For NGOs posting and reaching out regularly.",
      bullets: [
        "Everything in Starter",
        ...only(g.fullReport && FULL_REPORT_TOTAL.growth === null, "Full website reports whenever you need them"),
        ...only(g.socialCalendar && g.socialPosts > 0, `Social media calendar with ${g.socialPosts} AI-drafted posts a month, approved by your team`),
        ...only(g.emailToolConnection && g.emailCampaigns > 0, `Email campaigns through your Mailchimp or Brevo account: ${count(g.emailCampaigns, "AI-drafted campaign", "AI-drafted campaigns")} a month`),
        ...only(g.monthlyReport, "Monthly visibility report you can share with your board or funders"),
        count(g.teamMembers, "team member", "team members"),
      ],
      cta: "Choose Growth",
    },
    {
      id: "pro", title: c.pro.name, badge: c.pro.badge, price: price("pro"),
      audience: "For NGOs working with CSR partners and larger donors.",
      bullets: [
        "Everything in Growth",
        `${p.socialPosts} AI-drafted posts and ${count(p.emailCampaigns, "email campaign", "email campaigns")} a month`,
        ...only(p.peerComparison, "Compare your score with peer NGOs you choose"),
        ...only(p.quarterlyFunderReport, "Funder-ready visibility report every quarter"),
        ...only(p.quarterlyReviewCall, "Quarterly review call with the SEctOr team"),
        count(p.teamMembers, "team member", "team members"),
      ],
      cta: "Choose Pro",
    },
  ];
}

export function BillingPeriod({ value, onChange }: { value: BillingCycle; onChange: (period: BillingCycle) => void }) {
  return <div className="segmented-control pricing-cadence" role="group" aria-label="Billing period">
    {(["monthly", "annual"] as const).map(period => <button key={period} type="button" aria-pressed={period === value}
      onClick={() => onChange(period)}>{period === "monthly" ? "Monthly" : "Yearly"}</button>)}
  </div>;
}

export function CardPrice({ card, plans, cadence }: { card: PlanCard; plans: LivePlans; cadence: BillingCycle }) {
  if (card.id === "free" || plans.prices !== "ready") return <>{card.price}</>;
  return <>?{formatInr(planPrice(card.id, cadence, plans.configs))} <small>/ {cadence === "monthly" ? "month" : "year"}</small></>;
}

export interface ModalProps {
  plan: PaidPlan;
  billing?: BillingCycle;
  /** Opened from "Talk to us about sponsored plans": a CSR partner pays for the plan. */
  sponsored?: boolean;
  onClose: () => void;
  initialOrgName?: string;
  initialUserName?: string;
  initialEmail?: string;
  /** Prefilled note, e.g. that this is a renewal of the current plan. */
  initialNotes?: string;
}

export function PlanRequestModal({
  plan,
  billing = "monthly",
  sponsored = false,
  onClose,
  initialOrgName = "",
  initialUserName = "",
  initialEmail = "",
  initialNotes = "",
}: ModalProps) {
  const plans = usePlans(), { configs, prices } = plans;
  const [orgName, setOrgName] = useState(initialOrgName);
  const [userName, setUserName] = useState(initialUserName);
  const [email, setEmail] = useState(initialEmail);
  const [notes, setNotes] = useState(sponsored ? "A CSR partner may fund our plan. Please tell us about sponsored plans." : initialNotes);
  const [targetPlan, setTargetPlan] = useState<PaidPlan>(plan);
  const [cadence, setCadence] = useState<BillingCycle>(billing);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const formId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  submittingRef.current = status === "submitting";

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    const focusableSelector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]';
    dialog?.querySelector<HTMLElement>(focusableSelector)?.focus();

    function keepFocusInside(event: KeyboardEvent) {
      if (event.key === "Escape" && !submittingRef.current) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(focusableSelector)];
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    dialog?.addEventListener("keydown", keepFocusInside);
    return () => {
      dialog?.removeEventListener("keydown", keepFocusInside);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const planName = configs[targetPlan].name;
  const price = planPrice(targetPlan, cadence, configs);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!orgName.trim() || !userName.trim() || !email.trim()) return;

    setStatus("submitting");
    try {
      await api("/plan-requests", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        body: {
          organizationName: orgName.trim(),
          contactName: userName.trim(),
          email: email.trim(),
          plan: targetPlan,
          billingCycle: cadence,
          notes: notes.trim() || undefined,
        },
      });
      setStatus("success");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${formId}-title`}
      onClick={(e) => {
        if (e.target === e.currentTarget && status !== "submitting") onClose();
      }}
    >
      <div className="modal-card" ref={dialogRef}>
        <button type="button" className="modal-dismiss" aria-label="Close invoice request" onClick={onClose} disabled={status === "submitting"}>×</button>
        {status === "success" ? (
          <div aria-live="polite" style={{ textAlign: "center", padding: "var(--s-4) 0" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                background: "var(--brand-soft)",
                color: "var(--pine)",
                fontSize: "24px",
                marginBottom: "var(--s-4)",
              }}
            >
              <Mark passed />
            </div>
            <h2 className="headline" id={`${formId}-title`} style={{ fontSize: "24px" }}>
              Request received
            </h2>
            <p className="prose" style={{ marginTop: "var(--s-3)", fontSize: "15px" }}>
              Thank you, <strong>{userName}</strong>. The SEctOr team will write to you at{" "}
              <strong>{email}</strong> about the invoice for <strong>{orgName}</strong> on the <strong>{planName}</strong> plan.
            </p>
            <div className="actions" style={{ justifyContent: "center", marginTop: "var(--s-6)" }}>
              <button type="button" className="btn" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <div>
            <h2 className="headline" id={`${formId}-title`} style={{ fontSize: "24px" }}>
              {sponsored ? "Talk to us about sponsored plans" : `Ask for a ${planName} invoice`}
            </h2>
            <p className="muted small" style={{ marginTop: "var(--s-2)" }}>
              You pay by invoice through NEFT, RTGS or UPI. Nothing is charged now, and nothing renews by itself.
            </p>

            <form onSubmit={handleSubmit} style={{ marginTop: "var(--s-5)" }}>
              <label className="field">
                <span className="field-label">Your NGO&apos;s name</span>
                <input
                  className="input"
                  type="text"
                  required
                  maxLength={200}
                  autoComplete="organization"
                  placeholder="e.g. Hope Foundation"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                />
              </label>

              <div className="modal-field-row">
                <label className="field">
                  <span className="field-label">Your name</span>
                  <input
                    className="input"
                    type="text"
                    required
                    maxLength={200}
                    autoComplete="name"
                    placeholder="First and last name"
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Work email</span>
                  <input
                    className="input"
                    type="email"
                    required
                    maxLength={320}
                    autoComplete="email"
                    placeholder="name@ngo.org"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
              </div>

              <div className="modal-field-row">
                <label className="field">
                  <span className="field-label">Plan</span>
                  <select className="input" value={targetPlan} onChange={(e) => setTargetPlan(e.target.value as PaidPlan)}>
                    {PAID_PLANS.map((p) => <option value={p} key={p}>{configs[p].name}{prices === "ready" && ` (₹${formatInr(configs[p].monthlyPrice)} a month + GST)`}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Billing</span>
                  <select className="input" value={cadence} onChange={(e) => setCadence(e.target.value as BillingCycle)}>
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual (2 months free)</option>
                  </select>
                </label>
              </div>

              <div style={{ marginTop: "var(--s-3)", padding: "var(--s-2) var(--s-3)", background: "var(--paper)", borderRadius: "var(--radius)", fontSize: "13px" }}>
                <span>Invoice amount: </span>
                {prices === "ready" ? <><strong>₹{formatInr(price)} + 18% GST</strong> {cadence === "annual" ? "a year" : "a month"}</>
                  : prices === "loading" ? "Loading price…" : <>we&apos;ll confirm it before you pay. <button type="button" className="btn-link" onClick={plans.retry}>Try again</button></>}
              </div>

              <label className="field" style={{ marginTop: "var(--s-4)" }}>
                <span className="field-label">Notes or questions (optional)</span>
                <textarea
                  className="input"
                  style={{ minHeight: "72px" }}
                  maxLength={2000}
                  placeholder="Your website address, or anything we should know."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              {status === "error" && (
                <p role="alert" className="notice notice-attention small" style={{ marginTop: "var(--s-3)" }}>
                  Could not send your request. Check your connection and try again.
                </p>
              )}

              <div className="actions" style={{ marginTop: "var(--s-5)", justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-quiet" onClick={onClose} disabled={status === "submitting"}>
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={status === "submitting"}>
                  {status === "submitting" ? "Sending…" : "Send request"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
