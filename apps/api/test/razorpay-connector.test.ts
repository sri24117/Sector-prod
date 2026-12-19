import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asRazorpayPayment, isRazorpayTestKey, verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature } from "@sector/connectors";

describe("Razorpay signatures", () => {
  const secret = "test_key_secret";
  const sign = (body: string, key = secret) => createHmac("sha256", key).update(body).digest("hex");

  it("accepts Checkout's signature over order_id|payment_id and nothing else", () => {
    const signature = sign("order_A|pay_B");
    expect(verifyRazorpayPaymentSignature({ orderId: "order_A", paymentId: "pay_B", signature }, secret)).toBe(true);
    expect(verifyRazorpayPaymentSignature({ orderId: "order_A", paymentId: "pay_C", signature }, secret)).toBe(false);
    expect(verifyRazorpayPaymentSignature({ orderId: "order_A", paymentId: "pay_B", signature: signature.toUpperCase() }, secret)).toBe(true);
    expect(verifyRazorpayPaymentSignature({ orderId: "order_A", paymentId: "pay_B", signature: sign("order_A|pay_B", "other") }, secret)).toBe(false);
    expect(verifyRazorpayPaymentSignature({ orderId: "order_A", paymentId: "pay_B", signature: "not-hex" }, secret)).toBe(false);
  });

  it("checks webhooks against the exact raw body", () => {
    const body = '{"event":"payment.captured"}';
    expect(verifyRazorpayWebhookSignature(body, sign(body, "wh"), "wh")).toBe(true);
    expect(verifyRazorpayWebhookSignature(`${body} `, sign(body, "wh"), "wh")).toBe(false);
    expect(verifyRazorpayWebhookSignature(body, sign(body, "wh"), "other")).toBe(false);
  });

  it("tells test keys from live keys, and parses payment entities strictly", () => {
    expect(isRazorpayTestKey("rzp_test_abc")).toBe(true);
    expect(isRazorpayTestKey("rzp_live_abc")).toBe(false);
    expect(asRazorpayPayment({ id: "pay_1", order_id: "order_1", amount: 100, currency: "INR", status: "captured" })).toEqual({ id: "pay_1", orderId: "order_1", amount: 100, currency: "INR", status: "captured" });
    expect(() => asRazorpayPayment({ id: "pay_1", amount: "100", currency: "INR", status: "captured" })).toThrow();
  });
});
