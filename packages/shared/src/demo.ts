import { PLANS, PLAN_NAMES, type Plan } from "@sector/shared/plans";

// Fictional local-only accounts. The seed CLI refuses production. These are
// ordinary users: plan/role/tenant/consent checks never special-case their IDs.
export const DEMO_PASSWORD = "demo-password-2026";
export const DEMO_ACCOUNTS = PLANS.map((plan) => ({
  plan,
  label: PLAN_NAMES[plan],
  email: `${plan}@demo.sector.local`,
  userId: `sector-demo-${plan}-owner`,
  organizationId: `sector-demo-${plan}`,
  organizationName: `Prakash Learning Trust · ${PLAN_NAMES[plan]} (Demo)`,
}));
export function demoAccount(plan: Plan) { return DEMO_ACCOUNTS.find((account) => account.plan === plan)!; }
