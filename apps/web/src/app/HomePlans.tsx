"use client";

// The homepage's paid plans. The words, prices, badge and button labels come from the same
// source as /pricing (planCards in lib/plans-ui.tsx, fed by the live plan table), and each button
// opens the same invoice request dialog, so the two pages cannot drift apart.

import { useState } from "react";
import { PlanRequestModal, planCards, usePlanConfigs, type PaidPlan } from "../lib/plans-ui";

export function StarterPrice() {
  return usePlanConfigs().starter.monthlyPrice.toLocaleString("en-IN");
}

export default function HomePlans() {
  const configs = usePlanConfigs();
  const [selected, setSelected] = useState<PaidPlan | null>(null);
  const cards = planCards(configs).filter((card) => card.id !== "free");

  return (
    <>
      <div className="home-plans">
        {cards.map((card) => {
          const featured = !!card.badge;
          return (
            <article key={card.id} className="home-plan card-hover" data-featured={featured ? "" : undefined}>
              <div className="home-plan-head">
                <h3>{card.title}</h3>
                {card.badge && <span className="chip chip-win">{card.badge}</span>}
              </div>
              <p className="home-plan-for">{card.audience}</p>
              <p className="home-plan-price"><b>{card.price}</b></p>
              <button type="button" className={`btn${featured ? "" : " btn-quiet"}`} onClick={() => setSelected(card.id as PaidPlan)}>
                {card.cta}
              </button>
              <ul className="home-plan-list">
                {card.bullets.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </article>
          );
        })}
      </div>
      {selected && <PlanRequestModal plan={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
