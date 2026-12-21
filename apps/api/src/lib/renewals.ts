import { and, eq, gt, isNotNull, ne } from "drizzle-orm";
import { rawDb, schema } from "@sector/db";
import { PLAN_GRACE_DAYS, PLAN_NAMES, normalizePlan } from "@sector/shared/plans";
import type { EmailTransport } from "@sector/connectors";
import { sendRenewalReminderEmail } from "./email.js";

// Plans are paid by invoice with no auto-renewal, so a term ends unless ops send and collect the next
// invoice. This lists what is coming up and, on request, emails the owners once per term:
// a week before the paid term ends, and again once it has ended and only the grace days are left.
// organizations.plan_expires_at already includes the grace days (lib/plan-invoicing.ts).

const DAY = 86_400_000;
export type RenewalState = "ending_soon" | "in_grace" | "lapsed";
export interface RenewalRow {
  organizationId: string; organizationName: string; plan: string; planName: string;
  termEnd: Date; lapsesAt: Date; state: RenewalState; daysLeft: number;
  owners: { name: string; email: string }[];
}

/** Paid organizations whose term ends within `days`, is in grace, or lapsed in the last 30 days. */
export async function upcomingRenewals(now = new Date(), days = 14): Promise<RenewalRow[]> {
  const rows = await rawDb.select().from(schema.organizations).where(and(
    isNotNull(schema.organizations.planExpiresAt), ne(schema.organizations.plan, "free"), eq(schema.organizations.readOnlyDemo, false),
    gt(schema.organizations.planExpiresAt, new Date(now.getTime() - 30 * DAY)),
  ));
  const out: RenewalRow[] = [];
  for (const org of rows) {
    const lapsesAt = org.planExpiresAt!, termEnd = new Date(lapsesAt.getTime() - PLAN_GRACE_DAYS * DAY);
    if (termEnd.getTime() - now.getTime() > days * DAY) continue;
    const state: RenewalState = lapsesAt <= now ? "lapsed" : termEnd <= now ? "in_grace" : "ending_soon";
    const owners = await rawDb.select({ name: schema.users.name, email: schema.users.email }).from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(and(eq(schema.memberships.organizationId, org.id), eq(schema.memberships.role, "owner")));
    out.push({ organizationId: org.id, organizationName: org.name, plan: org.plan, planName: PLAN_NAMES[normalizePlan(org.plan)], termEnd, lapsesAt, state,
      daysLeft: Math.ceil(((state === "ending_soon" ? termEnd : lapsesAt).getTime() - now.getTime()) / DAY), owners });
  }
  return out.sort((a, b) => a.lapsesAt.getTime() - b.lapsesAt.getTime());
}

/**
 * Emails owners of plans ending within a week, and of plans in grace. Each organization, term and
 * kind is emailed once: sends are recorded in security_event_log and checked before sending.
 */
export async function sendRenewalReminders(now = new Date(), deps: { transport?: EmailTransport | null } = {}): Promise<{ sent: number; skipped: number; notConfigured: boolean }> {
  let sent = 0, skipped = 0;
  for (const row of await upcomingRenewals(now)) {
    if (row.state === "lapsed" || (row.state === "ending_soon" && row.daysLeft > 7)) { skipped++; continue; }
    const kind = row.state === "ending_soon" ? "soon" : "grace";
    const detail = `term=${row.termEnd.toISOString()};kind=${kind}`;
    const done = await rawDb.select({ id: schema.securityEventLog.id }).from(schema.securityEventLog).where(and(
      eq(schema.securityEventLog.organizationId, row.organizationId), eq(schema.securityEventLog.action, "renewal_reminder_sent"), eq(schema.securityEventLog.detail, detail),
    )).limit(1);
    if (done.length || !row.owners.length) { skipped++; continue; }
    let any = false;
    for (const owner of row.owners) {
      const ok = await sendRenewalReminderEmail({ to: owner.email, name: owner.name, organizationId: row.organizationId, organizationName: row.organizationName, planName: row.planName, termEnd: row.termEnd, lapsesAt: row.lapsesAt, kind }, { transport: deps.transport });
      if (!ok) return { sent, skipped, notConfigured: true };
      any = true;
    }
    if (any) {
      await rawDb.insert(schema.securityEventLog).values({ organizationId: row.organizationId, action: "renewal_reminder_sent", result: "success", detail });
      sent++;
    }
  }
  return { sent, skipped, notConfigured: false };
}
