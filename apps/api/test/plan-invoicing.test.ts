import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { quotePlanRequest, transitionPlanRequest } from "../src/lib/plan-invoicing.js";

const paidAt = new Date("2026-12-01T10:00:00Z");
const org = async (id = crypto.randomUUID()) => { await rawDb.insert(schema.organizations).values({ id, name: "Invoice test" }); return id; };
async function request(plan = "growth", billingCycle = plan === "starter" ? "one_time" : "monthly") {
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
beforeEach(async () => { await pool.query("TRUNCATE organizations, plan_requests, security_event_log CASCADE"); });
afterAll(async () => { await pool.query("TRUNCATE organizations, plan_requests, security_event_log CASCADE"); await pool.end(); });

describe("manual invoicing and Starter launch credit", () => {
  it("records a one-time payment and activates Starter only after the complete ops path", async () => {
    const organizationId = await org(); const id = await request("starter");
    await expect(transitionPlanRequest({ requestId: id, action: "activated", organizationId })).rejects.toThrow("Cannot move");
    const invoiced = await invoice(id, organizationId);
    expect(invoiced).toMatchObject({ invoiceSubtotal: 1999, creditAmount: 0, creditSourceRequestId: null, paidAt: null, organizationId });
    await transitionPlanRequest({ requestId: id, action: "paid", now: paidAt });
    const activated = await transitionPlanRequest({ requestId: id, action: "activated", now: new Date(paidAt.getTime() + 1000) });
    expect(activated.paidAt).toEqual(paidAt);
    const events = await rawDb.select().from(schema.securityEventLog).where(eq(schema.securityEventLog.organizationId, organizationId));
    expect(events.find((event) => event.action === "plan_request_activated")).toMatchObject({ result: "success", detail: `request=${id};plan=starter;credit=0` });
    expect((await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)))[0]!.plan).toBe("starter");
    await expect(transitionPlanRequest({ requestId: id, action: "activated" })).rejects.toThrow("Cannot move");
  });

  it("quotes without reserving, applies ₹1,999 once, and preserves full price for later months", async () => {
    const organizationId = await org(); const source = await starter(organizationId); const id = await request();
    const now = new Date(paidAt.getTime() + 29 * 86_400_000);
    expect(await quotePlanRequest(id, organizationId, now)).toEqual({ base: 5999, credit: 1999, subtotal: 4000, creditSourceRequestId: source, creditExpiresAt: "2026-12-31T10:00:00.000Z" });
    expect((await rawDb.select().from(schema.planRequests).where(eq(schema.planRequests.id, id)))[0]!.creditAmount).toBe(0);
    expect(await invoice(id, organizationId, now)).toMatchObject({ invoiceSubtotal: 4000, creditAmount: 1999, creditSourceRequestId: source });
    await transitionPlanRequest({ requestId: id, action: "paid", now });
    await expect(transitionPlanRequest({ requestId: id, action: "declined", now })).rejects.toThrow("Cannot move");
    await transitionPlanRequest({ requestId: id, action: "activated", now });
    expect(await quotePlanRequest(await request(), organizationId, now)).toMatchObject({ credit: 0, subtotal: 5999 });
  });

  it("checks the exact 30-day boundary, rejects future/missing dates, and excludes annual/higher plans", async () => {
    const organizationId = await org(); const source = await starter(organizationId); const id = await request();
    expect((await quotePlanRequest(id, organizationId, new Date(paidAt.getTime() + 30 * 86_400_000))).credit).toBe(1999);
    for (const now of [new Date(paidAt.getTime() - 1), new Date(paidAt.getTime() + 30 * 86_400_000 + 1)]) expect((await quotePlanRequest(id, organizationId, now)).credit).toBe(0);
    for (const [plan, cycle, base] of [["growth", "annual", 53999], ["pro", "monthly", 12999], ["max", "monthly", 21999]] as const) expect(await quotePlanRequest(await request(plan, cycle), organizationId, paidAt)).toMatchObject({ base, credit: 0, subtotal: base });
    await rawDb.update(schema.planRequests).set({ paidAt: null }).where(eq(schema.planRequests.id, source));
    expect((await quotePlanRequest(id, organizationId, paidAt)).credit).toBe(0);
  });

  it("does not use another organization's purchase and refuses rebinding a persisted invoice", async () => {
    const a = await org(); const b = await org(); await starter(a); const id = await request();
    expect(await quotePlanRequest(id, b, paidAt)).toMatchObject({ credit: 0, subtotal: 5999 });
    await invoice(id, b);
    await expect(quotePlanRequest(id, a, paidAt)).rejects.toThrow("different organization");
    await expect(transitionPlanRequest({ requestId: id, action: "paid", organizationId: a, now: paidAt })).rejects.toThrow("different organization");
  });

  it("serializes simultaneous credit reservations and releases a declined reservation", async () => {
    const organizationId = await org(); await starter(organizationId); const a = await request(); const b = await request();
    const results = await Promise.all([invoice(a, organizationId), invoice(b, organizationId)]);
    expect(results.map((row) => row.creditAmount).sort()).toEqual([0, 1999]);
    const discounted = results.find((row) => row.creditAmount === 1999)!;
    await transitionPlanRequest({ requestId: discounted.id, action: "declined", now: paidAt });
    expect((await invoice(await request(), organizationId)).creditAmount).toBe(1999);
  });

  it("rejects an expired reserved credit at payment and never downgrades an existing plan", async () => {
    const organizationId = await org(); await starter(organizationId); const id = await request(); await invoice(id, organizationId);
    await expect(transitionPlanRequest({ requestId: id, action: "paid", now: new Date(paidAt.getTime() + 30 * 86_400_000 + 1) })).rejects.toThrow("expired");
    expect(await quotePlanRequest(id, organizationId, new Date(paidAt.getTime() + 31 * 86_400_000))).toMatchObject({ subtotal: 4000, credit: 1999 });
    expect((await rawDb.select().from(schema.planRequests).where(eq(schema.planRequests.id, id)))[0]!.paidAt).toBeNull();
    await transitionPlanRequest({ requestId: id, action: "paid", now: paidAt });
    await rawDb.update(schema.organizations).set({ plan: "max" }).where(eq(schema.organizations.id, organizationId));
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
