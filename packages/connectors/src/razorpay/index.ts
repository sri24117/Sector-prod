import { createHmac, timingSafeEqual } from "node:crypto";
import { request } from "undici";

// Razorpay Orders API + Checkout (ADR-0006 update of 2026-12-19). Card, UPI and bank details are
// entered on Razorpay's own checkout; SEctOr only ever sees order and payment IDs.
// The API host is fixed: no organization, model or config can point the secret key elsewhere.
const API = "https://api.razorpay.com/v1";

export interface RazorpayCredentials { keyId: string; keySecret: string }
export interface RazorpayOrder { id: string; amount: number; currency: string; receipt: string | null; status: string }
export interface RazorpayPayment { id: string; orderId: string | null; amount: number; currency: string; status: string }

export interface RazorpayGateway {
  /** Creates an order. Razorpay de-duplicates nothing for us, so callers reuse an open order before asking for a new one. */
  createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<RazorpayOrder>;
  fetchPayment(paymentId: string): Promise<RazorpayPayment>;
}

/** Test keys start with rzp_test_. Anything else is treated as live. */
export function isRazorpayTestKey(keyId: string): boolean { return keyId.startsWith("rzp_test_"); }

function equalHex(expected: string, given: string): boolean {
  if (!/^[0-9a-f]+$/i.test(given)) return false;
  const a = Buffer.from(expected, "hex"), b = Buffer.from(given.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checkout's success callback: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export function verifyRazorpayPaymentSignature(input: { orderId: string; paymentId: string; signature: string }, keySecret: string): boolean {
  const expected = createHmac("sha256", keySecret).update(`${input.orderId}|${input.paymentId}`).digest("hex");
  return equalHex(expected, input.signature);
}

/** Webhooks: HMAC-SHA256 of the exact raw request body with the webhook secret (not the key secret). */
export function verifyRazorpayWebhookSignature(rawBody: string | Buffer, signature: string, webhookSecret: string): boolean {
  const expected = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  return equalHex(expected, signature);
}

function asOrder(row: unknown): RazorpayOrder {
  const o = row as Record<string, unknown> | null;
  if (!o || typeof o.id !== "string" || typeof o.amount !== "number" || typeof o.currency !== "string" || typeof o.status !== "string") throw new Error("Razorpay returned an invalid order.");
  return { id: o.id, amount: o.amount, currency: o.currency, receipt: typeof o.receipt === "string" ? o.receipt : null, status: o.status };
}

export function asRazorpayPayment(row: unknown): RazorpayPayment {
  const p = row as Record<string, unknown> | null;
  if (!p || typeof p.id !== "string" || typeof p.amount !== "number" || typeof p.currency !== "string" || typeof p.status !== "string") throw new Error("Razorpay returned an invalid payment.");
  return { id: p.id, orderId: typeof p.order_id === "string" ? p.order_id : null, amount: p.amount, currency: p.currency, status: p.status };
}

export function razorpayGateway(credentials: RazorpayCredentials): RazorpayGateway {
  const auth = `Basic ${Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString("base64")}`;
  async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const response = await request(`${API}${path}`, {
      method, maxRedirections: 0, signal: AbortSignal.timeout(15_000),
      headers: { authorization: auth, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.body.text();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      // Razorpay's error description is safe to log; it never contains the key secret.
      let description = "";
      try { description = String((JSON.parse(text) as { error?: { description?: string } }).error?.description ?? ""); } catch { /* not JSON */ }
      throw new Error(`Razorpay request failed (${response.statusCode})${description ? `: ${description}` : ""}`);
    }
    return JSON.parse(text);
  }
  return {
    async createOrder({ amountPaise, receipt, notes }) {
      if (!Number.isInteger(amountPaise) || amountPaise < 100) throw new Error("Razorpay orders must be at least ₹1, in whole paise.");
      // payment_capture: capture automatically, so a successful payment is final money, not a hold.
      return asOrder(await call("POST", "/orders", { amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), notes, payment_capture: 1 }));
    },
    async fetchPayment(paymentId) {
      if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new Error("Invalid Razorpay payment ID.");
      return asRazorpayPayment(await call("GET", `/payments/${paymentId}`));
    },
  };
}
