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

describe("online checkout after the 20 Dec 2026 pricing", () => {
  it("offers nothing online even with Razorpay configured: every plan is paid by invoice", async () => {
    const { cookie, orgId } = await signup("invoice-only");
    expect((await call(cookie, "GET", "/billing/options")).json()).toMatchObject({ onlinePayments: false, purchases: [] });
    for (const [plan, billingCycle] of [["starter", "monthly"], ["growth", "monthly"], ["growth", "annual"], ["pro", "monthly"]] as const) {
      const checkout = await call(cookie, "POST", "/billing/checkout", { plan, billingCycle, buyerStateCode: "36" });
      expect(checkout.statusCode, `${plan}:${billingCycle}`).toBe(400);
      expect(checkout.json().error).toBe("not_self_serve");
    }
    expect((await call(cookie, "POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" })).statusCode).toBe(400);
    expect(orders).toHaveLength(0); // no Razorpay order was ever created
    expect(await plan(orgId)).toBe("free");
    expect((await call(cookie, "GET", "/billing/payments")).json()).toEqual([]);
  });

  it("ignores a correctly signed webhook for an order SEctOr never made", async () => {
    const response = await webhook("payment.captured", { id: "pay_T9", orderId: "order_unknown", amount: 100, status: "captured" });
    expect(response.statusCode).toBeLessThan(500);
    expect((await rawDb.select().from(schema.payments))).toHaveLength(0);
  });
});
