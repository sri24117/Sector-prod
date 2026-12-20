import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { quotePlanRequest, transitionPlanRequest } from "../src/lib/plan-invoicing.js";
import { clearPlanConfigCache } from "../src/lib/plan-config.js";

const paidAt = new Date("2026-12-01T10:00:00Z");
const org = async (id = crypto.randomUUID()) => { await rawDb.insert(schema.organizations).values({ id, name: "Invoice test" }); return id; };
async function request(plan = "growth", billingCycle = "monthly") {
  const [row] = await rawDb.insert(schema.planRequests).values({ organizationName: "Invoice test", contactName: "Owner", email: "owner@example.org", plan, billingCycle }).returning();
  return row!.id;
}
async function invoice(id: string, organizationId: string, now = paidAt) {
  await transitionPlanRequest({ requestId: id, action: "contacted", now });
  return transitionPlanRequest({ requestId: id, action: "invoiced", organizationId, now });
}
async function starter(organizationId: string) {
  const id = await request("starter"); await invoice(id, organizationId);
  await transitionPlanRequest({ requestId: id, action: "paid", now: paidAt });
  await transitionPlanRequest({ requestId: id, action: "activated", now: paidAt });
  return id;
}
beforeEach(async () => { await pool.query("TRUNCATE organizations, plan_requests, security_event_log CASCADE"); clearPlanConfigCache(); });
afterAll(async () => { await pool.query("TRUNCATE organizations, plan_requests, security_event_log CASCADE"); await pool.end(); });

describe("manual invoicing (pricing of 20 Dec 2026)", () => {
  it("records a payment and activates monthly Starter only after the complete ops path, setting the billing date", async () => {
    const organizationId = await org(); const id = await request("starter");
    await expect(transitionPlanRequest({ requestId: id, action: "activated", organizationId })).rejects.toThrow("Cannot move");
    const invoiced = await invoice(id, organizationId);
    expect(invoiced).toMatchObject({ invoiceSubtotal: 1499, creditAmount: 0, creditSourceRequestId: null, paidAt: null, organizationId });
    await transitionPlanRequest({ requestId: id, action: "paid", now: paidAt });
    const activatedAt = new Date(paidAt.getTime() + 1000);
    const activated = await transitionPlanRequest({ requestId: id, action: "activated", now: activatedAt });
    expect(activated.paidAt).toEqual(paidAt);
    const events = await rawDb.select().from(schema.securityEventLog).where(eq(schema.securityEventLog.organizationId, organizationId));
    expect(events.find((event) => event.action === "plan_request_activated")).toMatchObject({ result: "success", detail: `request=${id};plan=starter;credit=0` });
    expect((await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)))[0]).toMatchObject({ plan: "starter", billingAnchorAt: activatedAt });
    await expect(transitionPlanRequest({ requestId: id, action: "activated" })).rejects.toThrow("Cannot move");
  });

  it("quotes every plan and cadence at the handoff's prices, with no launch credit", async () => {
    const organizationId = await org(); await starter(organizationId);
    for (const [plan, cycle, base] of [["starter", "annual", 14999], ["growth", "monthly", 3999], ["growth", "annual", 39999], ["pro", "monthly", 7999], ["pro", "annual", 79999]] as const) {
      expect(await quotePlanRequest(await request(plan, cycle), organizationId, paidAt)).toEqual({ base, credit: 0, subtotal: base, creditSourceRequestId: null, creditExpiresAt: null });
    }
  });

  it("takes prices from the plan_configs table, so they change without a release", async () => {
    const organizationId = await org();
    await rawDb.update(schema.planConfigs).set({ monthlyPrice: 3499 }).where(eq(schema.planConfigs.plan, "growth"));
    try {
      clearPlanConfigCache();
      expect((await quotePlanRequest(await request("growth"), organizationId, paidAt)).subtotal).toBe(3499);
    } finally {
      await rawDb.update(schema.planConfigs).set({ monthlyPrice: 3999 }).where(eq(schema.planConfigs.plan, "growth"));
      clearPlanConfigCache();
    }
  });

  it("will not invoice a request made under the old pricing (one-time Starter or Max)", async () => {
    const organizationId = await org();
    for (const [plan, cycle] of [["starter", "one_time"], ["max", "monthly"]] as const) {
      const id = await request(plan, cycle);
      await transitionPlanRequest({ requestId: id, action: "contacted", now: paidAt });
      await expect(transitionPlanRequest({ requestId: id, action: "invoiced", organizationId, now: paidAt })).rejects.toThrow("Invalid stored plan");
      expect((await transitionPlanRequest({ requestId: id, action: "declined", now: paidAt })).status).toBe("declined");
    }
  });

  it("does not use another organization's purchase and refuses rebinding a persisted invoice", async () => {
    const a = await org(); const b = await org(); await starter(a); const id = await request();
    expect(await quotePlanRequest(id, b, paidAt)).toMatchObject({ credit: 0, subtotal: 3999 });
    await invoice(id, b);
    await expect(quotePlanRequest(id, a, paidAt)).rejects.toThrow("different organization");
    await expect(transitionPlanRequest({ requestId: id, action: "paid", organizationId: a, now: paidAt })).rejects.toThrow("different organization");
  });

  it("never downgrades an existing plan", async () => {
    const organizationId = await org(); const id = await request("starter"); await invoice(id, organizationId);
    await transitionPlanRequest({ requestId: id, action: "paid", now: paidAt });
    await rawDb.update(schema.organizations).set({ plan: "pro" }).where(eq(schema.organizations.id, organizationId));
    await expect(transitionPlanRequest({ requestId: id, action: "activated", now: paidAt })).rejects.toThrow("downgrade");
  });

  it("refuses missing organization binding, skipped transitions and unknown requests", async () => {
    const id = await request();
    await expect(transitionPlanRequest({ requestId: id, action: "paid" })).rejects.toThrow("Cannot move");
    await transitionPlanRequest({ requestId: id, action: "contacted" });
    await expect(transitionPlanRequest({ requestId: id, action: "invoiced" })).rejects.toThrow("Organization ID");
    await expect(quotePlanRequest(id, "missing")).rejects.toThrow("Organization not found");
    await expect(quotePlanRequest("missing", "missing")).rejects.toThrow("Plan request not found");
  });
});
