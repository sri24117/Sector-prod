// Paid add-ons sold on top of a plan (build plan 2026-12-19, section 2). The API enforces them; the
// web app reads this file for locked states. Set by operations only (apps/api/src/scripts/set-addon.ts).
import { normalizePlan, planRank, PLAN_NAMES, type Plan } from "./plans.js";

export const ADDONS = ["impact_reporting", "donor_reporting"] as const;
export type Addon = (typeof ADDONS)[number];

export const ADDON_INFO: Readonly<Record<Addon, { label: string; description: string; requires: readonly Addon[] }>> = {
  impact_reporting: {
    label: "Impact reporting",
    description: "Record your programmes, indicators and monthly results once, and get charts, a short summary and an impact report.",
    requires: [],
  },
  donor_reporting: {
    label: "Donor and CSR reporting",
    description: "Turn the same programme results into a report for each funder, including a CSR template for companies in India.",
    // HUMAN DECISION REQUIRED (D04): requires impact reporting, or includes it. Placeholder: requires it.
    requires: ["impact_reporting"],
  },
};

// HUMAN DECISION REQUIRED (D02): which plans can buy add-ons. Placeholder: any paid plan, Starter included.
export const ADDON_MIN_PLAN: Plan = "starter";

// TODO(founder) (D03): add-on prices and cadence. Null means not for sale yet; no price is promised.
export const ADDON_PRICES: Readonly<Record<Addon, { monthly: number | null; annual: number | null }>> = {
  impact_reporting: { monthly: null, annual: null },
  donor_reporting: { monthly: null, annual: null },
};

export function isAddon(v: string): v is Addon {
  return (ADDONS as readonly string[]).includes(v);
}

export interface AddonGrant { addon: string; activeFrom: Date; expiresAt: Date | null }

/**
 * Add-ons in force now. `plan` must be the plan in force (a lapsed plan already reads as Free).
 * An add-on counts only on a plan that can carry add-ons, inside its dates, and with what it requires.
 */
export function activeAddons(grants: readonly AddonGrant[], plan: string | null | undefined, now: Date = new Date()): Set<Addon> {
  if (planRank(normalizePlan(plan)) < planRank(ADDON_MIN_PLAN)) return new Set();
  const live = new Set<Addon>();
  for (const g of grants) {
    if (isAddon(g.addon) && g.activeFrom.getTime() <= now.getTime() && (!g.expiresAt || g.expiresAt.getTime() > now.getTime())) live.add(g.addon);
  }
  for (const a of [...live]) if (ADDON_INFO[a].requires.some((r) => !live.has(r))) live.delete(a);
  return live;
}

/** Plain-language refusal that says what is missing. */
export function addonRequiredMessage(addon: Addon, plan: string | null | undefined): string {
  const p = normalizePlan(plan);
  if (planRank(p) < planRank(ADDON_MIN_PLAN)) return `${ADDON_INFO[addon].label} is an add-on for paid plans (${PLAN_NAMES[ADDON_MIN_PLAN]} and above). Contact SEctOr to request an invoice.`;
  const needs = ADDON_INFO[addon].requires.map((r) => ADDON_INFO[r].label);
  return `${ADDON_INFO[addon].label} is an add-on${needs.length ? ` and needs ${needs.join(" and ")}` : ""}. Contact SEctOr to add it to your plan.`;
}
