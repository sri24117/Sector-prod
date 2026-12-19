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

// The one shared sales demo (apps/api/src/lib/seed-pitch-demo.ts). Unlike the local accounts above
// it may exist in production, so it has no usable password: POST /auth/demo opens it only when
// PITCH_DEMO_ENABLED=true, and organizations.read_only_demo makes the API refuse every change.
// Fictional organization; its website uses the reserved .example domain, which never resolves.
export const PITCH_DEMO = {
  userId: "sector-pitch-demo-owner",
  organizationId: "sector-pitch-demo",
  email: "sample@demo.sector.local",
  userName: "Sample viewer",
  organizationName: "Nirmala Learning Foundation (Sample)",
  websiteUrl: "https://nirmala-learning.example/",
  plan: "growth" as const,
};
