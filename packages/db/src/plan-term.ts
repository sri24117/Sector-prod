// The plan in force for an organization row. A paid term whose end date has passed counts as
// "free" everywhere the API reads the organization through scopedDb() or withContentPacks(), so a
// lapsed monthly or annual plan stops unlocking paid features without anyone running set-plan.
// The stored plan is kept as `storedPlan` so screens and ops can say what lapsed.
export function planInForce<T extends { plan: string; planExpiresAt: Date | null }>(org: T, now = new Date()): T & { storedPlan: string; planExpired: boolean } {
  const expired = org.planExpiresAt !== null && org.planExpiresAt.getTime() <= now.getTime();
  return { ...org, plan: expired ? "free" : org.plan, storedPlan: org.plan, planExpired: expired };
}
