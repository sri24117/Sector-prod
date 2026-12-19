import { createHmac } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import type { RazorpayGateway, RazorpayPayment } from "@sector/connectors";
import { financialYear } from "@sector/shared/billing";
import { buildApp } from "../src/app.js";
import { billingConfig } from "../src/lib/billing.js";

// Self-serve Razorpay checkout through the real API and database, with a fake Razorpay: no
// network call, no real key, nothing charged. Signatures are computed with test secrets.
const KEY_SECRET = "test_key_secret", WEBHOOK_SECRET = "test_webhook_secret";
const config = billingConfig({ RAZORPAY_KEY_ID: "rzp_test_sector", RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET });

const orders: { amountPaise: number; receipt: string }[] = [];
const captured = new Map<string, RazorpayPayment>();
const gateway: RazorpayGateway = {
  async createOrder({ amountPaise, receipt }) { orders.push({ amountPaise, receipt }); return { id: `order_T${orders.length}`, amount: amountPaise, currency: "INR", receipt, status: "created" }; },
  async fetchPayment(id) { const p = captured.get(id); if (!p) throw new Error("not found"); return p; },
};

let app: FastifyInstance; let ip = 0;
const from = () => `198.51.100.${(++ip % 250) + 1}`;
const call = (cookie: string, method: "GET" | "POST", url: string, payload?: unknown) => app.inject({ method, url, remoteAddress: from(), headers: { cookie }, payload: payload as never });
async function signup(tag: string) {
  const r = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: from(), payload: { acceptTerms: true, organizationName: `Billing ${tag}`, name: `Owner ${tag}`, email: `${tag}@billing.test`, password: "long-enough-password" } });
  const c = r.cookies.find((x) => x.name === "sector_session")!;
  return { cookie: `${c.name}=${c.value}`, orgId: r.json().organizationId as string };
}
const plan = async (orgId: string) => (await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, orgId)))[0]!.plan;
const sign = (body: string, key: string) => createHmac("sha256", key).update(body).digest("hex");
function pay(orderId: string, amount: number, n: number, status = "captured") {
  const payment = { id: `pay_T${n}`, orderId, amount, currency: "INR", status };
  captured.set(payment.id, payment);
  return { orderId, paymentId: payment.id, signature: sign(`${orderId}|${payment.id}`, KEY_SECRET) };
}
function webhook(event: string, payment: { id: string; orderId: string; amount: number; status: string }, key = WEBHOOK_SECRET) {
  const body = JSON.stringify({ event, payload: { payment: { entity: { id: payment.id, order_id: payment.orderId, amount: payment.amount, currency: "INR", status: payment.status } } } });
  return app.inject({ method: "POST", url: "/billing/razorpay/webhook", headers: { "content-type": "application/json", "x-razorpay-signature": sign(body, key) }, payload: body });
}

beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("EMAIL_FROM", "");
  app = await buildApp({ razorpay: gateway, billingConfig: config }); await app.ready();
});
const wipe = () => pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, plan_requests, payments, invoice_counters CASCADE");
beforeEach(async () => { await wipe(); orders.length = 0; captured.clear(); });
afterAll(async () => { vi.unstubAllEnvs(); await wipe(); await app.close(); await pool.end(); });

describe("self-serve checkout", () => {
  it("charges Starter with GST, activates it once, and issues invoice number 1 of the year", async () => {
    const { cookie, orgId } = await signup("starter");
    expect((await call(cookie, "GET", "/billing/options")).json()).toMatchObject({ onlinePayments: true, livemode: false });
    const checkout = await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" });
    expect(checkout.statusCode).toBe(201);
    expect(checkout.json()).toMatchObject({ amountPaise: 235_882, taxablePaise: 199_900, cgstPaise: 17_991, sgstPaise: 17_991, igstPaise: 0, keyId: "rzp_test_sector", livemode: false });
    expect(JSON.stringify(checkout.json())).not.toContain(KEY_SECRET);
    expect(await plan(orgId)).toBe("free"); // nothing changes before payment

    const verified = await call(cookie, "POST", "/billing/verify", pay(checkout.json().orderId, 235_882, 1));
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({ status: "paid", invoiceNumber: `SEC/${financialYear(new Date())}/0001` });
    expect(await plan(orgId)).toBe("starter");

    // The webhook for the same payment arrives afterwards: nothing happens twice.
    const again = await webhook("payment.captured", { id: "pay_T1", orderId: checkout.json().orderId, amount: 235_882, status: "captured" });
    expect(again.json()).toEqual({ status: "paid" });
    const events = await rawDb.select().from(schema.securityEventLog).where(eq(schema.securityEventLog.organizationId, orgId));
    expect(events.filter((e) => e.action === "payment_captured")).toHaveLength(1);
    expect(events.filter((e) => e.action === "plan_request_activated")).toHaveLength(1);

    const invoice = await call(cookie, "GET", `/billing/invoices/${verified.json().paymentId}`);
    expect(invoice.json()).toMatchObject({ livemode: false, amounts: { totalPaise: 235_882 }, buyer: { stateCode: "36", gstin: null }, line: { listPriceRupees: 1999, creditRupees: 0 } });
    expect(invoice.json().seller).toMatchObject({ testMode: true, gstin: "[set SELLER_GSTIN]" });
  });

  it("applies the ₹1,999 Starter credit to the first Growth month and uses IGST out of state", async () => {
    const { cookie, orgId } = await signup("growth");
    const starter = await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" });
    await call(cookie, "POST", "/billing/verify", pay(starter.json().orderId, 235_882, 2));
    const growth = await call(cookie, "POST", "/billing/checkout", { plan: "growth", billingCycle: "monthly", buyerGstin: "27AAPFU0939F1ZV" });
    expect(growth.json()).toMatchObject({ creditRupees: 1999, taxablePaise: 400_000, igstPaise: 72_000, amountPaise: 472_000 });
    const paid = await call(cookie, "POST", "/billing/verify", pay(growth.json().orderId, 472_000, 3));
    expect(paid.json()).toMatchObject({ status: "paid", invoiceNumber: `SEC/${financialYear(new Date())}/0002` });
    expect(await plan(orgId)).toBe("growth");
  });

  it("reuses an open identical order instead of creating a second credit claim", async () => {
    const { cookie } = await signup("reuse");
    const first = await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "29" });
    const second = await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "29" });
    expect(second.statusCode).toBe(200);
    expect(second.json().orderId).toBe(first.json().orderId);
    expect(orders).toHaveLength(1);
    // A different state abandons the old order and declines its plan request.
    const third = await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" });
    expect(third.json().orderId).not.toBe(first.json().orderId);
    const [old] = await rawDb.select().from(schema.payments).where(eq(schema.payments.providerOrderId, first.json().orderId));
    expect(old!.status).toBe("abandoned");
    // If the abandoned order is paid anyway, nobody is activated twice: it goes to review.
    const late = await call(cookie, "POST", "/billing/verify", pay(first.json().orderId, first.json().amountPaise, 4));
    expect(late.json().status).toBe("needs_review");
  });

  it("refuses bad input, staff, downgrades, a second Starter and other plans", async () => {
    const { cookie, orgId } = await signup("refuse");
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "pro", billingCycle: "monthly", buyerStateCode: "36" })).statusCode).toBe(400);
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "growth", billingCycle: "annual", buyerStateCode: "36" })).statusCode).toBe(400);
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time" })).json().error).toBe("state_required");
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerGstin: "27AAPFU0939F1ZA" })).json().error).toBe("invalid_gstin");
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36", buyerGstin: "27AAPFU0939F1ZV" })).json().error).toBe("state_mismatch");
    await rawDb.update(schema.organizations).set({ plan: "growth" }).where(eq(schema.organizations.id, orgId));
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" })).statusCode).toBe(409);
    await rawDb.update(schema.memberships).set({ role: "staff" }).where(eq(schema.memberships.organizationId, orgId));
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "growth", billingCycle: "monthly", buyerStateCode: "36" })).statusCode).toBe(403);
    expect(orders).toHaveLength(0);
  });

  it("rejects a forged signature, another organization's order, and an amount that doesn't match", async () => {
    const a = await signup("tenant-a"), b = await signup("tenant-b");
    const order = (await call(a.cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" })).json();
    const proof = pay(order.orderId, order.amountPaise, 5);
    expect((await call(b.cookie, "POST", "/billing/verify", proof)).statusCode).toBe(404); // cross-tenant
    expect((await call(a.cookie, "POST", "/billing/verify", { ...proof, signature: sign(`${order.orderId}|pay_T5`, "wrong") })).statusCode).toBe(400);
    expect(await plan(a.orgId)).toBe("free");
    captured.set("pay_T5", { id: "pay_T5", orderId: order.orderId, amount: 100, currency: "INR", status: "captured" });
    const short = await call(a.cookie, "POST", "/billing/verify", proof);
    expect(short.json().status).toBe("needs_review");
    expect(await plan(a.orgId)).toBe("free");
  });

  it("waits on an authorized payment and lets the webhook finish it", async () => {
    const { cookie, orgId } = await signup("pending");
    const order = (await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" })).json();
    const pending = await call(cookie, "POST", "/billing/verify", pay(order.orderId, order.amountPaise, 6, "authorized"));
    expect(pending.statusCode).toBe(202);
    expect(await plan(orgId)).toBe("free");
    expect((await webhook("order.paid", { id: "pay_T6", orderId: order.orderId, amount: order.amountPaise, status: "captured" })).json()).toEqual({ status: "paid" });
    expect(await plan(orgId)).toBe("starter");
  });

  it("holds a Growth payment for review when the Starter credit expired before payment", async () => {
    const { cookie, orgId } = await signup("expired");
    const starter = (await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" })).json();
    await call(cookie, "POST", "/billing/verify", pay(starter.orderId, starter.amountPaise, 7));
    const growth = (await call(cookie, "POST", "/billing/checkout", { plan: "growth", billingCycle: "monthly", buyerStateCode: "36" })).json();
    await rawDb.update(schema.planRequests).set({ paidAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(schema.planRequests.plan, "starter"));
    const result = await call(cookie, "POST", "/billing/verify", pay(growth.orderId, growth.amountPaise, 8));
    expect(result.json().status).toBe("needs_review");
    expect(await plan(orgId)).toBe("starter");
    const [row] = await rawDb.select().from(schema.payments).where(eq(schema.payments.providerOrderId, growth.orderId));
    expect(row).toMatchObject({ status: "needs_review", providerPaymentId: "pay_T8", invoiceNumber: null });
  });

  it("drops webhooks with a bad signature and ignores events it doesn't handle", async () => {
    const bad = await webhook("payment.captured", { id: "pay_X", orderId: "order_X", amount: 100, status: "captured" }, "wrong");
    expect(bad.statusCode).toBe(400);
    expect((await webhook("refund.created", { id: "pay_X", orderId: "order_X", amount: 100, status: "captured" })).json()).toEqual({ ignored: "refund.created" });
    expect((await webhook("payment.captured", { id: "pay_X", orderId: "order_X", amount: 100, status: "captured" })).json()).toEqual({ status: "unknown_order" });
  });

  it("stays off without keys, and refuses live keys unless allowed with full seller details", async () => {
    expect(billingConfig({}).disabledReason).toBe("not_configured");
    expect(billingConfig({ RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "s" }).disabledReason).toBe("live_not_enabled");
    expect(billingConfig({ RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "s", RAZORPAY_ALLOW_LIVE: "true" }).disabledReason).toBe("seller_incomplete");
    const live = billingConfig({ RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "s", RAZORPAY_ALLOW_LIVE: "true", SELLER_LEGAL_NAME: "S", SELLER_ADDRESS: "A", SELLER_GSTIN: "27AAPFU0939F1ZV", INVOICE_SAC_CODE: "998314" });
    expect(live).toMatchObject({ disabledReason: null, razorpay: { livemode: true }, seller: { stateCode: "27", complete: true } });
    const off = await buildApp({ billingConfig: billingConfig({}) }); await off.ready();
    const { cookie } = await signup("off");
    const r = await off.inject({ method: "POST", url: "/billing/checkout", headers: { cookie }, payload: { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" } });
    expect(r.statusCode).toBe(503);
    await off.close();
  });
});
