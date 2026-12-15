"use client";

// The homepage's three paid plans. Prices, names, badges and button words come from the same
// sources as /pricing (packages/shared plans.ts and PLANS_CONFIG), and each button opens the
// same plan request dialog, so the two pages cannot drift apart. The feature lines are a short
// summary of PLANS_CONFIG; the full comparison stays on /pricing.

import { useState } from "react";
import type { ReactNode } from "react";
import type { Plan } from "@sector/shared/plans";
import { PLANS_CONFIG, PlanRequestModal, formatInr } from "../lib/plans-ui";
import { GoogleAdsLogo, WordPressLogo } from "./home-mocks";

const SUMMARY: Partial<Record<Plan, { audience: string; lines: { text: string; logo?: ReactNode; soon?: boolean }[] }>> = {
  starter: {
    audience: "For fixing and posting",
    lines: [
      { text: "Structured-data fix, with restore", logo: <WordPressLogo size={18} /> },
      { text: "Full-site crawl and PDF report" },
      { text: "15 drafted posts a month" },
      { text: "Posting calendar and peer scores" },
    ],
  },
  growth: {
    audience: "For several channels",
    lines: [
      { text: "Everything in Starter" },
      { text: "No monthly cap on drafts, for now" },
      { text: "Draft handoff to Postiz" },
      { text: "Coming: automatic posting", soon: true },
    ],
  },
  pro: {
    audience: "For Ad Grant accounts",
    lines: [
      { text: "Everything in Growth" },
      { text: "Ad Grants compliance checker", logo: <GoogleAdsLogo size={18} /> },
      { text: "Coming: compliance alerts", soon: true },
      { text: "Coming: periodic team review", soon: true },
    ],
  },
};

export default function HomePlans() {
  const [selected, setSelected] = useState<Plan | null>(null);
  const plans = PLANS_CONFIG.filter((p) => SUMMARY[p.id]);

  return (
    <>
      <div className="home-plans">
        {plans.map((plan) => {
          const s = SUMMARY[plan.id]!;
          const featured = plan.badgeType === "active";
          return (
            <article key={plan.id} className="home-plan card-hover" data-featured={featured ? "" : undefined}>
              <div className="home-plan-head">
                <h3>{plan.name}</h3>
                <span className={`chip${featured ? " chip-win" : ""}`}>{plan.badge}</span>
              </div>
              <p className="home-plan-for">{s.audience}</p>
              <p className="home-plan-price"><b>₹{formatInr(plan.monthly)}</b> <span>a month</span></p>
              <p className="home-plan-year">or ₹{formatInr(plan.annual)} a year</p>
              <button type="button" className={`btn${featured ? "" : " btn-quiet"}`} onClick={() => setSelected(plan.id)}>
                {plan.cta}
              </button>
              <ul className="home-plan-list">
                {s.lines.map((l) => (
                  <li key={l.text} data-soon={l.soon ? "" : undefined}>{l.logo}{l.text}</li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      {selected && <PlanRequestModal plan={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
