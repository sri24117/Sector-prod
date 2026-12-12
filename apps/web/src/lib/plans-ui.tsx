"use client";

import { useEffect, useId, useRef, useState } from "react";
import { PLAN_NAMES, PLAN_PRICES, type Plan } from "@sector/shared/plans";
import { api } from "./api";
import { Mark } from "./ui";

export interface PlanConfig {
  id: Plan;
  name: string;
  monthly: number;
  annual: number;
  badge: string;
  badgeType: "open" | "active" | "waitlist";
  audience: string;
  live: string[];
  comingSoon?: string[];
  cta: string;
}

export const PLANS_CONFIG: PlanConfig[] = [
  {
    id: "free",
    name: PLAN_NAMES.free,
    ...PLAN_PRICES.free,
    badge: "Open to everyone",
    badgeType: "open",
    audience: "For non-profits and charities wanting to understand where their website stands today.",
    live: [
      "Public search & AI visibility audit",
      "Visibility score out of 100 with check weights",
      "Plain-language manual fix instructions for all 7 checks",
    ],
    cta: "Run free audit",
  },
  {
    id: "starter",
    name: PLAN_NAMES.starter,
    ...PLAN_PRICES.starter,
    badge: "Available now",
    badgeType: "active",
    audience: "For organizations ready to fix their search presence live and publish compliant stories.",
    live: [
      "Everything in Free",
      "Live 1-click WordPress structured-data fix with restore",
      "Verified full-site deep crawl & download-ready PDF report",
      "15 drafted content pieces a month (DPDP consent gated)",
      "Manual posting calendar with team member assignment",
      "Campaign packs and public website peer comparisons",
    ],
    cta: "Ask for an invoice",
  },
  {
    id: "growth",
    name: PLAN_NAMES.growth,
    ...PLAN_PRICES.growth,
    badge: "Founding-member waitlist",
    badgeType: "waitlist",
    audience: "For established non-profits building multi-channel digital authority and donor outreach.",
    live: [
      "Everything in Starter",
      "Assisted Postiz draft handoff (connection required)",
      "Drafted content with no monthly cap yet",
    ],
    comingSoon: [
      "Automated social platform publishing",
      "Grants, CSR RFQs & tenders discovery watchlist",
    ],
    cta: "Join the waitlist",
  },
  {
    id: "pro",
    name: PLAN_NAMES.pro,
    ...PLAN_PRICES.pro,
    badge: "Founding-member waitlist",
    badgeType: "waitlist",
    audience: "For high-impact organizations unlocking and defending Google Ad Grants ad spend.",
    live: [
      "Everything in Growth",
      "Google Ad Grants compliance checker (requires confirmed FCRA)",
    ],
    comingSoon: [
      "Automated ad compliance alerts and MCC actions",
      "Periodic human review by the SEctOr team",
    ],
    cta: "Join the waitlist",
  },
];

export interface MatrixRow {
  name: string;
  free: string;
  starter: string;
  growth: string;
  pro: string;
  highlight?: boolean;
}

export interface MatrixCategory {
  title: string;
  rows: MatrixRow[];
}

export const COMPARISON_MATRIX: MatrixCategory[] = [
  {
    title: "Audit & Website Visibility",
    rows: [
      { name: "Public 7-check search & AI assistant scan", free: "Yes", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "Score breakdown (0–100) & manual fix steps", free: "Yes", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "Verified full-site deep crawl & print PDF", free: "—", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "1-click live WordPress structured data fix & restore", free: "—", starter: "Yes", growth: "Yes", pro: "Yes" },
    ],
  },
  {
    title: "Content & Communications",
    rows: [
      { name: "Brand voice intake & style profile", free: "—", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "DPDP Act beneficiary consent manager", free: "—", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "AI-assisted content drafting allowance", free: "—", starter: "15 pieces/mo", growth: "No cap yet", pro: "No cap yet", highlight: true },
      { name: "Publishing calendar (manual posting)", free: "—", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "Campaign packs & manual multi-channel planning", free: "?", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "Assisted Postiz draft handoff", free: "?", starter: "?", growth: "Connection required", pro: "Connection required" },
      { name: "Direct social auto-publishing", free: "—", starter: "—", growth: "Coming soon", pro: "Coming soon" },
    ],
  },
  {
    title: "Research & Ad Grants",
    rows: [
      { name: "Public website peer comparison", free: "?", starter: "Yes", growth: "Yes", pro: "Yes" },
      { name: "4-pillar research report (SEO, GEO, UI/UX, Brand)", free: "—", starter: "Planned", growth: "Planned", pro: "Planned" },
      { name: "Grants & CSR RFQs discovery watchlist", free: "—", starter: "—", growth: "Coming soon", pro: "Coming soon" },
      { name: "Google Ad Grants compliance monitoring", free: "—", starter: "—", growth: "—", pro: "Yes (FCRA required)" },
      { name: "Periodic human review by SEctOr ops team", free: "—", starter: "—", growth: "—", pro: "Coming soon" },
    ],
  },
];

export function formatInr(val: number): string {
  return val.toLocaleString("en-IN");
}

export function StatusCell({ val }: { val: string }) {
  if (val === "Yes") {
    return <span className="matrix-status matrix-status-yes"><Mark passed /> Yes</span>;
  }
  if (val === "—") {
    return <span className="matrix-status matrix-status-locked" aria-label="Not included">—</span>;
  }
  if (val.includes("Coming soon")) {
    return <span className="matrix-status matrix-status-soon"><span aria-hidden="true">•</span> Coming soon</span>;
  }
  if (val.includes("Planned")) {
    return <span className="matrix-status matrix-status-soon"><span aria-hidden="true">•</span> Planned</span>;
  }
  return <span className="matrix-status" style={{ fontWeight: 500 }}>{val}</span>;
}

export interface ModalProps {
  plan: Plan;
  billing?: "monthly" | "annual";
  onClose: () => void;
  initialOrgName?: string;
  initialUserName?: string;
  initialEmail?: string;
}

export function PlanRequestModal({
  plan,
  billing = "monthly",
  onClose,
  initialOrgName = "",
  initialUserName = "",
  initialEmail = "",
}: ModalProps) {
  const [orgName, setOrgName] = useState(initialOrgName);
  const [userName, setUserName] = useState(initialUserName);
  const [email, setEmail] = useState(initialEmail);
  const [notes, setNotes] = useState("");
  const [targetPlan, setTargetPlan] = useState<Plan>(plan);
  const [cadence, setCadence] = useState<"monthly" | "annual">(billing);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const formId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  submittingRef.current = status === "submitting";

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const isWaitlist = targetPlan === "growth" || targetPlan === "pro";
  const planObj = (PLANS_CONFIG.find((p) => p.id === targetPlan) ?? PLANS_CONFIG[1])!;
  const price = cadence === "annual" ? planObj.annual : planObj.monthly;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!orgName.trim() || !userName.trim() || !email.trim()) return;

    setStatus("submitting");
    try {
      await api("/plan-requests", {
        method: "POST",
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
              {isWaitlist ? "You are on the waitlist" : "Request received"}
            </h2>
            <p className="prose" style={{ marginTop: "var(--s-3)", fontSize: "15px" }}>
              Thank you, <strong>{userName}</strong>. The SEctOr team will contact you at{" "}
              <strong>{email}</strong> regarding onboarding and manual invoicing for{" "}
              <strong>{orgName}</strong> on the <strong>{planObj.name}</strong> plan.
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
              {isWaitlist ? `Join the ${planObj.name} Waitlist` : `Request ${planObj.name} Plan Invoice`}
            </h2>
            <p className="muted small" style={{ marginTop: "var(--s-2)" }}>
              You pay by invoice. SEctOr&apos;s team will contact you; nothing is charged now.
            </p>

            <form onSubmit={handleSubmit} style={{ marginTop: "var(--s-5)" }}>
              <label className="field">
                <span className="field-label">Organization name</span>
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

              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "var(--s-3)", marginTop: "var(--s-4)" }}>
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

              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "var(--s-3)", marginTop: "var(--s-4)" }}>
                <label className="field">
                  <span className="field-label">Plan</span>
                  <select
                    className="input"
                    value={targetPlan}
                    onChange={(e) => setTargetPlan(e.target.value as Plan)}
                  >
                    <option value="starter">Starter (₹{PLAN_PRICES.starter.monthly.toLocaleString("en-IN")}/mo + GST)</option>
                    <option value="growth">Growth (₹{PLAN_PRICES.growth.monthly.toLocaleString("en-IN")}/mo + GST) [Waitlist]</option>
                    <option value="pro">Pro (₹{PLAN_PRICES.pro.monthly.toLocaleString("en-IN")}/mo + GST) [Waitlist]</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Billing cycle</span>
                  <select
                    className="input"
                    value={cadence}
                    onChange={(e) => setCadence(e.target.value as "monthly" | "annual")}
                  >
                    <option value="monthly">Monthly (+18% GST)</option>
                    <option value="annual">Annual (~25% savings)</option>
                  </select>
                </label>
              </div>

              <div style={{ marginTop: "var(--s-3)", padding: "var(--s-2) var(--s-3)", background: "var(--paper)", borderRadius: "var(--radius)", fontSize: "13px" }}>
                <span>Invoice estimate: </span>
                <strong>₹{formatInr(price)} + 18% GST</strong> {cadence === "annual" ? "per year" : "per month"}
              </div>

              <label className="field" style={{ marginTop: "var(--s-4)" }}>
                <span className="field-label">Notes or questions (optional)</span>
                <textarea
                  className="input"
                  style={{ minHeight: "72px" }}
                  maxLength={2000}
                  placeholder="Website address, FCRA registration status, or any specific requirements..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              {status === "error" && (
                <p role="alert" className="notice notice-attention small" style={{ marginTop: "var(--s-3)" }}>
                  Could not submit your request. Please check your connection and try again.
                </p>
              )}

              <div className="actions" style={{ marginTop: "var(--s-5)", justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-quiet" onClick={onClose} disabled={status === "submitting"}>
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={status === "submitting"}>
                  {status === "submitting" ? "Sending…" : isWaitlist ? "Join waitlist" : "Send invoice request"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
