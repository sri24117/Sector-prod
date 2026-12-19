import { describe, it, expect } from "vitest";
import { resendEmail } from "@sector/connectors";
import { sendPaymentProblemEmail, sendPaymentReceiptEmail, sendWelcomeEmail } from "../src/lib/email.js";

// The new payment and onboarding emails, through the real Resend adapter with its request seam:
// no API key, no network call, nothing sent.
type Call = { url: string; body: Record<string, unknown> };
function mockTransport() {
  const calls: Call[] = [];
  const transport = resendEmail({ apiKey: "re_test_key", fromAddress: "SEctOr <no-reply@sector.org>" }, {
    request: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> }); return { ok: true, status: 200, json: async () => ({ id: `email-${calls.length}` }) }; },
  });
  return { calls, transport };
}
const payment = { paymentId: "pay-row-1", to: "owner@ngo.org", contactName: "Asha <b>", organizationName: "Prakash Trust", planName: "Starter", totalPaise: 235_882, invoiceNumber: "SEC/26-27/0001", livemode: false };

describe("sales emails", () => {
  it("sends nothing without a configured provider", async () => {
    expect(await sendPaymentReceiptEmail(payment, { transport: null })).toBe(false);
    expect(await sendPaymentProblemEmail({ ...payment, kind: "failed", attemptId: "pay_1" }, { transport: null })).toBe(false);
    expect(await sendWelcomeEmail({ userId: "u1", to: "a@b.org", name: "A", organizationName: "O" }, { transport: null })).toBe(false);
  });

  it("receipt: amount with GST, invoice link, test-mode label, escaped name, one send per payment", async () => {
    const { calls, transport } = mockTransport();
    expect(await sendPaymentReceiptEmail(payment, { transport, appUrl: "https://app.sector.org/" })).toBe(true);
    const body = calls[0]!.body;
    expect(body.subject).toBe("[Test] Payment received: SEctOr Starter");
    expect(body.text).toContain("Rs 2,358.82");
    expect(body.text).toContain("https://app.sector.org/billing/invoice/pay-row-1");
    expect(body.text).toContain("TEST MODE");
    expect(body.html).toContain("Asha &lt;b&gt;");
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    const live = mockTransport();
    await sendPaymentReceiptEmail({ ...payment, livemode: true }, { transport: live.transport });
    expect(live.calls[0]!.body.subject).toBe("Payment received: SEctOr Starter");
    expect(String(live.calls[0]!.body.text)).not.toContain("TEST MODE");
  });

  it("failed payment: says nothing was charged and links back to the plan page", async () => {
    const { calls, transport } = mockTransport();
    await sendPaymentProblemEmail({ ...payment, kind: "failed", attemptId: "pay_9" }, { transport, appUrl: "https://app.sector.org", notifyTo: "ops@sector.org" });
    expect(calls).toHaveLength(1); // ops only hear about payments that need review
    expect(calls[0]!.body.subject).toBe("Your SEctOr payment didn't go through");
    expect(calls[0]!.body.text).toContain("nothing was charged");
    expect(calls[0]!.body.text).toContain("https://app.sector.org/plan");
  });

  it("needs review: reassures the buyer and tells the ops inbox what to do", async () => {
    const { calls, transport } = mockTransport();
    await sendPaymentProblemEmail({ ...payment, kind: "needs_review", attemptId: "pay_9" }, { transport, notifyTo: "ops@sector.org" });
    expect(calls.map((c) => c.body.to)).toEqual([["owner@ngo.org"], ["ops@sector.org"]]);
    expect(calls[0]!.body.text).toContain("You don't need to pay again");
    expect(calls[1]!.body.text).toContain("plan-request ops script");
  });

  it("welcome: links straight to the first audit", async () => {
    const { calls, transport } = mockTransport();
    await sendWelcomeEmail({ userId: "u1", to: "a@b.org", name: "Asha", organizationName: "Prakash Trust" }, { transport, appUrl: "https://app.sector.org" });
    expect(calls[0]!.body.text).toContain("https://app.sector.org/welcome");
    expect(calls[0]!.body.subject).toBe("Welcome to SEctOr: see your website's score");
  });
});
