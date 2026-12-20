"use client";
import Link from "next/link";
import { useState } from "react";
import { Mark, Wordmark } from "../../lib/ui";
import { BillingPeriod, CardPrice, PlanRequestModal, planCards, PriceNotice, usePlans, type PaidPlan } from "../../lib/plans-ui";

// Copy: SEctOr Pricing Handoff, section 4 (20 Dec 2026). The Ad Grants estimate and the Ad Grants
// setup add-on are left out for now; email campaigns name only the tools SEctOr connects today.

export default function PricingPage() {
  const plans = usePlans();
  const [selected, setSelected] = useState<{ plan: PaidPlan; sponsored: boolean } | null>(null);
  const [cadence, setCadence] = useState<"monthly" | "annual">("monthly");
  const cards = planCards(plans);

  return (
    <main className="page">
      <header className="shell-top" style={{ marginBottom: "var(--s-7)" }}>
        <Wordmark />
        <div className="shell-user">
          <Link className="small" href="/">Check my website</Link>
          <Link className="small" href="/login">Log in</Link>
        </div>
      </header>

      <div className="pricing-header">
        <h1 className="headline">Simple plans for NGOs that want to be found</h1>
        <p className="muted prose" style={{ margin: "var(--s-3) auto 0" }}>
          Prices in rupees, plus 18% GST. Pay by invoice through NEFT, RTGS or UPI. No auto-renewal.
        </p>
      </div>

      <BillingPeriod value={cadence} onChange={setCadence} />
      <PriceNotice plans={plans} />
      <div className="pricing-grid">
        {cards.map((card) => (
          <article key={card.id} className="pricing-card" data-featured={card.badge ? "" : undefined}>
            <div className="pricing-card-top">
              <div className="pricing-card-head">
                <h2 className="pricing-plan-name">{card.title}</h2>
                {card.badge && <span className="chip chip-win" style={{ fontSize: "12px", padding: "1px 8px" }}>{card.badge}</span>}
              </div>
              <div className="pricing-amount">
                <span className="pricing-num"><CardPrice card={card} plans={plans} cadence={cadence} /></span>
              </div>
              <p className="pricing-desc small">{card.audience}</p>
              <ul className="pricing-features">
                {card.bullets.map((line) => (
                  <li key={line}>
                    <Mark passed />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="pricing-card-bottom">
              {card.id === "free" ? (
                <Link href="/" className="btn btn-quiet">{card.cta}</Link>
              ) : (
                <button type="button" className={`btn${card.badge ? "" : " btn-quiet"}`} onClick={() => setSelected({ plan: card.id as PaidPlan, sponsored: false })}>
                  {card.cta}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>

      <p className="pricing-honesty-note">
        Is a CSR partner funding your digital growth? Ask us about sponsored plans.{" "}
        <button type="button" className="btn-link" onClick={() => setSelected({ plan: "growth", sponsored: true })}>
          Talk to us about sponsored plans
        </button>
      </p>

      {selected && (
        <PlanRequestModal billing={cadence} plan={selected.plan} sponsored={selected.sponsored} onClose={() => setSelected(null)} />
      )}
    </main>
  );
}
