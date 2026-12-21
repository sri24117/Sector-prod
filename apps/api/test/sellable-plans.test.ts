import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { resendEmail } from "@sector/connectors";
import { PLAN_GRACE_DAYS } from "@sector/shared/plans";
import { buildApp } from "../src/app.js";
import { transitionPlanRequest } from "../src/lib/plan-invoicing.js";
import { sendRenewalReminders, upcomingRenewals } from "../src/lib/renewals.js";
import { sendRenewalReminderEmail } from "../src/lib/email.js";

// Selling Starter and Growth by invoice (audit of 20 Dec 2026): a request from inside the app is
// tied to its organization, ops can invoice and activate it without looking anything up, and a
// plan that never renews by itself is visible before it lapses.
const DAY = 86_400_000;
let app: FastifyInstance; let n = 0;
const wipe = () => pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, plan_requests CASCADE");

async function signup() {
  n += 1;
  const r = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `198.18.0.${n}`, payload: { acceptTerms: true, organizationName: `Sellable ${n}`, name: `Owner ${n}`, email: `owner${n}@sellable.test`, password: "long-enough-password" } });
  const c = r.cookies.find((x) => x.name === "sector_session")!;
  return { cookie: `${c.name}=${c.value}`, orgId: r.json().organizationId as string, email: `owner${n}@sellable.test` };
}
const request = (body: object, cookie?: string) => app.inject({ method: "POST", url: "/plan-requests", remoteAddress: `198.19.0.${++n}`, headers: cookie ? { cookie } : {}, payload: body });
const body = (plan: string, billingCycle = "monthly") => ({ organizationName: "Sellable NGO", contactName: "Owner", email: "owner@sellable.test", plan, billingCycle });
const latest = async () => (await rawDb.select().from(schema.planRequests)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]!;
const plan = async (orgId: string) => (await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, orgId)))[0]!;

beforeAll(async () => { vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("EMAIL_FROM", ""); await wipe(); app = await buildApp(); await app.ready(); });
beforeEach(wipe);
afterAll(async () => { vi.unstubAllEnvs(); await wipe(); await app.close(); await pool.end(); });

describe("invoice requests from inside the app", () => {
  it("links a signed-in request to its organization, so ops invoice and activate it without an ID", async () => {
    const { cookie, orgId } = await signup();
    expect((await request(body("growth"), cookie)).statusCode).toBe(202);
    const row = await latest();
    expect(row.organizationId).toBe(orgId);
    await transitionPlanRequest({ requestId: row.id, action: "contacted" });
    const invoiced = await transitionPlanRequest({ requestId: row.id, action: "invoiced" });
    expect(invoiced.invoiceSubtotal).toBe(3999);
    await transitionPlanRequest({ requestId: row.id, action: "paid" });
    await transitionPlanRequest({ requestId: row.id, action: "activated" });
    const org = await plan(orgId);
    expect(org.plan).toBe("growth");
    expect(org.planExpiresAt).not.toBeNull();
    expect(org.billingAnchorAt).not.toBeNull();
  });

  it("leaves a public request unlinked, and never links a session that doesn't count", async () => {
    await request(body("starter"));
    expect((await latest()).organizationId).toBeNull();
    await request(body("starter"), "sector_session=not-a-real-token");
    expect((await latest()).organizationId).toBeNull();
  });

  it("invoices Starter monthly and annually at the plan table's prices", async () => {
    const { cookie, orgId } = await signup();
    for (const [cycle, price] of [["monthly", 1499], ["annual", 14999]] as const) {
      await request(body("starter", cycle), cookie);
      const row = await latest();
      expect(row.organizationId).toBe(orgId);
      await transitionPlanRequest({ requestId: row.id, action: "contacted" });
      expect((await transitionPlanRequest({ requestId: row.id, action: "invoiced" })).invoiceSubtotal).toBe(price);
      await transitionPlanRequest({ requestId: row.id, action: "declined" });
    }
  });
});

describe("renewals", () => {
  async function paidOrg(planName: string, lapsesInDays: number) {
    const o = await signup();
    await rawDb.update(schema.organizations).set({ plan: planName, planExpiresAt: new Date(Date.now() + lapsesInDays * DAY) }).where(eq(schema.organizations.id, o.orgId));
    return o;
  }

  it("lists terms ending soon, in grace and lapsed, and leaves the rest out", async () => {
    const soon = await paidOrg("growth", PLAN_GRACE_DAYS + 5);      // paid term ends in 5 days
    const grace = await paidOrg("starter", 3);                      // term ended, 3 grace days left
    const lapsed = await paidOrg("growth", -2);                     // lapsed 2 days ago
    await paidOrg("growth", PLAN_GRACE_DAYS + 60);                  // far away
    const rows = await upcomingRenewals();
    expect(rows.map((r) => [r.organizationId, r.state])).toEqual([[lapsed.orgId, "lapsed"], [grace.orgId, "in_grace"], [soon.orgId, "ending_soon"]]);
    expect(rows.find((r) => r.organizationId === soon.orgId)).toMatchObject({ planName: "Growth", daysLeft: 5, owners: [{ email: soon.email }] });
  });

  it("emails each owner once per term, a week before the end and again in grace", async () => {
    const sent: { to: string[]; subject: string }[] = [];
    const transport = resendEmail({ apiKey: "re_test", fromAddress: "SEctOr <no-reply@sector.org>" }, {
      request: async (_url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ id: `e${sent.length}` }) }; },
    });
    const soon = await paidOrg("growth", PLAN_GRACE_DAYS + 5);
    await paidOrg("starter", 3);
    await paidOrg("growth", PLAN_GRACE_DAYS + 12); // ends in 12 days: listed, but not emailed yet
    expect(await sendRenewalReminders(new Date(), { transport })).toEqual({ sent: 2, skipped: 1, notConfigured: false });
    expect(sent.map((m) => m.subject).sort()).toEqual(["Your SEctOr Growth plan is due for renewal", expect.stringMatching(/^Your SEctOr Starter plan has ended: renew by /)]);
    expect(sent.find((m) => m.subject.includes("Growth"))!.to).toEqual([soon.email]);
    expect(await sendRenewalReminders(new Date(), { transport })).toMatchObject({ sent: 0 }); // no repeat for the same term
    expect(sent).toHaveLength(2);
    expect(await sendRenewalReminders(new Date(), { transport: null })).toMatchObject({ notConfigured: false, sent: 0 });
  });

  it("says nothing was sent when email isn't configured", async () => {
    await paidOrg("growth", PLAN_GRACE_DAYS + 2);
    expect(await sendRenewalReminders(new Date(), { transport: null })).toMatchObject({ sent: 0, notConfigured: true });
    expect(await sendRenewalReminderEmail({ to: "a@b.org", name: "A", organizationId: "o", organizationName: "O", planName: "Growth", termEnd: new Date(), lapsesAt: new Date(), kind: "soon" }, { transport: null })).toBe(false);
  });
});
