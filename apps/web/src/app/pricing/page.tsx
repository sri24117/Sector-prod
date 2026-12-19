"use client";
import Link from "next/link";
import { Mark, Wordmark } from "../../lib/ui";

import { useState } from "react";
import type { Plan } from "@sector/shared/plans";
import {
  PLANS_CONFIG,
  COMPARISON_MATRIX,
  formatInr,
  StatusCell,
  PlanRequestModal,
} from "../../lib/plans-ui";

const FAQS = [
  {
    q: "Do these prices include GST?",
    a: "No. 18% Goods & Services Tax (GST) is added to each invoice as mandated by Indian tax law. A GST-compliant tax invoice is provided for every payment.",
  },
  {
    q: "How do we pay?",
    a: "All payments are made via manual tax invoice. We accept NEFT/RTGS, direct bank transfer, and UPI. There is no automated card charging or unexpected recurring debit.",
  },
  {
    q: "Can we try SEctOr before paying anything?",
    a: "Yes. The homepage audit is 100% free with no signup or card needed. You can also sign up for a free account anytime to follow the manual remediation guides and track scores.",
  },
  {
    q: "What does the waitlist mean for Pro and Max?",
    a: "Pro and Max have additional services still being completed or awaiting provider setup. Joining the waitlist requests a conversation; it does not activate those services or charge you. Coming-soon features are labeled separately.",
  },
  {
    q: "Is Starter a subscription?",
    a: "No. Starter Audit & Fix is ₹1,999 plus GST once for one organization's website. It includes the full-site audit/PDF and the supported WordPress organization structured-data fix with approval, verification and restore. Content drafting and calendar tools start at Growth.",
  },
  {
    q: "How does the Starter upgrade credit work?",
    a: "The paid ₹1,999 Starter base price is credited once against the same organization's first monthly Growth payment within 30 days of Starter payment. Operations verifies the paid purchase. The first eligible Growth invoice is ₹4,000 plus GST; later months are ₹5,999 plus GST. Annual invoices are excluded. No credit is applied merely by entering an email address.",
  },
  {
    q: "What are the rules for Google Ad Grants?",
    a: "Declare your FCRA registration in SEctOr for operations to review and confirm. Max live Ad Grants monitoring is coming soon and also requires provider access and the completed Google Ads connection. A plan or FCRA confirmation alone does not enable live monitoring.",
  },
  {
    q: "Can we cancel or switch plans?",
    a: "Yes. Because billing is by invoice, you can change your plan or choose not to renew at the end of any billing cycle with no cancellation penalties.",
  },
];

export default function PricingPage() {
  const [billing, setBilling] = useState<"monthly" | "annual">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);

  return (
    <main className="page">
      {/* Top Navigation */}
      <header className="shell-top" style={{ marginBottom: "var(--s-7)" }}>
        <Wordmark />
        <div className="shell-user">
          <Link className="small" href="/">Run audit</Link>
          <Link className="small" href="/login">Log in</Link>
          <Link className="btn btn-quiet" href="/signup" style={{ padding: "4px 12px", fontSize: "13px" }}>Create account</Link>
        </div>
      </header>

      {/* Hero Header */}
      <div className="pricing-header">
        <h1 className="headline">Honest pricing for Indian non-profits</h1>
        <p className="muted prose" style={{ margin: "var(--s-3) auto 0" }}>
          All prices in Indian Rupees, exclusive of 18% GST. You pay by invoice — no credit card, no auto-renewal.
        </p>

        {/* Billing Cadence Toggle */}
        <div className="billing-toggle" role="group" aria-label="Billing frequency">
          <button
            type="button"
            className="toggle-btn"
            aria-pressed={billing === "monthly"}
            onClick={() => setBilling("monthly")}
          >
            Monthly billing
          </button>
          <button
            type="button"
            className="toggle-btn"
            aria-pressed={billing === "annual"}
            onClick={() => setBilling("annual")}
          >
            Annual billing
            <span className="toggle-badge">Save ~25%</span>
          </button>
        </div>
      </div>

      {/* Four Plan Cards */}
      <p className="pricing-free-note">Start with the <Link href="/">free website audit</Link>. No account or card needed. Choose a paid outcome when you are ready.</p>
      <div className="pricing-grid">
        {PLANS_CONFIG.filter((plan) => plan.id !== "free").map((plan) => {
          const isStarter = plan.id === "starter";
          const price = plan.one_time ?? (billing === "annual" ? plan.annual : plan.monthly)!;
          const isFree = plan.id === "free";

          return (
            <article
              key={plan.id}
              className="pricing-card"
              data-featured={isStarter ? "" : undefined}
            >
              <div className="pricing-card-top">
                <div className="pricing-card-head">
                  <h2 className="pricing-plan-name">{plan.name}</h2>
                  <span
                    className={`chip ${plan.badgeType === "active" ? "chip-win" : ""}`}
                    style={{ fontSize: "12px", padding: "1px 8px" }}
                  >
                    {plan.badge}
                  </span>
                </div>

                <div className="pricing-amount">
                  <span className="pricing-num">
                    {isFree ? "Free" : `₹${formatInr(price)}`}
                  </span>
                  {!isFree && (
                    <span className="pricing-tax">
                      + GST {isStarter ? "once · no renewal" : billing === "annual" ? "/ yr" : "/ mo"}
                    </span>
                  )}
                </div>

                <p className="pricing-desc small">{plan.audience}</p>

                <ul className="pricing-features">
                  {plan.live.map((feat, i) => (
                    <li key={`live-${i}`}>
                      <Mark passed />
                      <span>{feat}</span>
                    </li>
                  ))}
                  {plan.comingSoon?.map((feat, i) => (
                    <li key={`soon-${i}`} data-muted>
                      <span className="mark mark-attention" aria-hidden="true">•</span>
                      <span>{feat} <em className="small muted">(coming soon)</em></span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pricing-card-bottom">
                {isFree ? (
                  <Link href="/" className="btn btn-quiet">
                    {plan.cta}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={`btn ${isStarter ? "" : "btn-quiet"}`}
                    onClick={() => setSelectedPlan(plan.id)}
                  >
                    {plan.cta}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Honest line under Pro and Max */}
      <div className="pricing-honesty-note">
        <strong>Start small, grow when ready.</strong> Starter is a one-time audit and supported fix. Growth adds ongoing content tools. Pro and Max are waitlist offers; automatic posting, new research scans and live Ad Grants monitoring are coming soon.
      </div>

      {/* Comparison Matrix Section */}
      <section className="section" style={{ marginTop: "var(--s-8)" }}>
        <h2 className="section-heading">Detailed feature comparison</h2>
        <p className="muted prose" style={{ marginTop: "var(--s-2)" }}>
          Everything in SEctOr is designed for transparent operation. If a feature is not live, we say so plainly.
        </p>

        <div className="matrix-wrap" tabIndex={0} role="region" aria-label="Plan comparison, scrolls sideways">
          <table className="matrix-table" aria-label="Feature comparison matrix">
            <thead>
              <tr>
                <th scope="col" style={{ width: "40%" }}>Feature</th>
                <th scope="col">Free</th>
                <th scope="col" style={{ background: "var(--brand-soft)" }}>Starter</th>
                <th scope="col">Growth</th>
                <th scope="col">Pro</th>
                <th scope="col">Max</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_MATRIX.flatMap((cat, catIdx) => {
                const headerRow = (
                  <tr key={`cat-${catIdx}`}>
                    <td colSpan={6} className="matrix-category">
                      {cat.title}
                    </td>
                  </tr>
                );
                const rows = cat.rows.map((row, rowIdx) => (
                  <tr key={`row-${catIdx}-${rowIdx}`}>
                    <th scope="row" style={{ fontWeight: row.highlight ? 600 : 400 }}>
                      {row.name}
                    </th>
                    <td><StatusCell val={row.free} /></td>
                    <td style={{ background: "var(--brand-soft)" }}><StatusCell val={row.starter} /></td>
                    <td><StatusCell val={row.growth} /></td>
                    <td><StatusCell val={row.pro} /></td>
                    <td><StatusCell val={row.max} /></td>
                  </tr>
                ));
                return [headerRow, ...rows];
              })}
            </tbody>
          </table>
        </div>

        <p className="small muted" style={{ marginTop: "var(--s-4)" }}>
          * Growth includes 15 new content pieces per calendar month. Starter includes no content allowance. Pro and Max draft limits are under review; current limits and provider setup are shown in your workspace.
        </p>
      </section>

      {/* Frequently Asked Questions */}
      <section className="section">
        <h2 className="section-heading">Frequently asked questions</h2>
        <dl className="pricing-faq" style={{ marginTop: "var(--s-4)" }}>
          {FAQS.map((faq, i) => (
            <div key={`faq-${i}`} className="faq-item">
              <dt className="faq-q">{faq.q}</dt>
              <dd className="faq-a small prose">{faq.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Bottom Callout */}
      <section className="section" style={{ textAlign: "center", borderTop: "1px solid var(--line)", paddingTop: "var(--s-7)" }}>
        <h2 className="headline" style={{ fontSize: "24px" }}>Start with your website&apos;s free audit</h2>
        <p className="muted prose" style={{ margin: "var(--s-2) auto 0" }}>
          See your current score across search engines and AI assistants in 30 seconds.
        </p>
        <div className="actions" style={{ justifyContent: "center", marginTop: "var(--s-4)" }}>
          <Link className="btn" href="/">Run free audit</Link>
          <Link className="btn btn-quiet" href="/signup">Create account</Link>
        </div>
      </section>

      {/* Plan Request Modal (P02a) */}
      {selectedPlan && (
        <PlanRequestModal
          plan={selectedPlan}
          billing={billing}
          onClose={() => setSelectedPlan(null)}
        />
      )}
    </main>
  );
}
