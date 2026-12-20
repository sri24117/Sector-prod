import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { rawDb, scopedDb, schema } from "@sector/db";
import { asRazorpayPayment, verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature, type RazorpayGateway } from "@sector/connectors";
import { PLAN_NAMES, type Plan } from "@sector/shared/plans";
import { GST_RATE_PERCENT, SELF_SERVE_PURCHASES, gstStateName } from "@sector/shared/billing";
import { authenticate, logSecurityEvent, requireRole } from "../auth/middleware.js";
import { BillingError, billingConfig, gatewayFromConfig, settlePayment, startCheckout, type BillingConfig, type SettleOutcome } from "../lib/billing.js";
import { sendPaymentProblemEmail, sendPaymentReceiptEmail } from "../lib/email.js";

// Self-serve Razorpay checkout. Every org-facing route reads through scopedDb; the webhook has no
// session, so it identifies the payment only by a Razorpay order ID inside a signed body.
const CheckoutSchema = z.object({
  plan: z.enum(["starter", "growth", "pro"]),
  billingCycle: z.enum(["monthly", "annual"]),
  buyerStateCode: z.string().regex(/^\d{2}$/).optional(),
  buyerGstin: z.string().trim().max(15).optional(),
}).strict();
const VerifySchema = z.object({
  orderId: z.string().regex(/^order_[A-Za-z0-9]+$/),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/i),
}).strict();

type Row = typeof schema.payments.$inferSelect;

async function emailFor(row: Row) {
  const [request] = await rawDb.select().from(schema.planRequests).where(eq(schema.planRequests.id, row.planRequestId));
  return {
    paymentId: row.id, to: row.buyerEmail, contactName: request?.contactName ?? "there", organizationName: row.buyerName,
    planName: request ? PLAN_NAMES[request.plan as Plan] : "SEctOr", totalPaise: row.totalPaise, invoiceNumber: row.invoiceNumber, livemode: row.livemode,
  };
}

// Emails go out after the payment transaction commits, and never change its outcome.
async function notify(outcome: SettleOutcome, attemptId: string, log: FastifyBaseLogger): Promise<void> {
  try {
    if (outcome.status === "paid" && !outcome.alreadyPaid) await sendPaymentReceiptEmail(await emailFor(outcome.payment));
    if (outcome.status === "needs_review") await sendPaymentProblemEmail({ ...(await emailFor(outcome.payment)), kind: "needs_review", attemptId });
  } catch (err) { log.error({ err }, "payment email failed"); }
}

function publicOutcome(outcome: SettleOutcome) {
  if (outcome.status === "paid") return { status: "paid", paymentId: outcome.payment.id, invoiceNumber: outcome.payment.invoiceNumber, message: "Payment received. Your plan is active now." };
  if (outcome.status === "needs_review") return { status: "needs_review", paymentId: outcome.payment.id, message: "We received your payment and are confirming it by hand. You don't need to pay again; we'll email you when your plan is active." };
  if (outcome.status === "pending") return { status: "pending", message: "Razorpay is still confirming this payment. Your plan switches on as soon as it does; you don't need to pay again." };
  if (outcome.status === "failed") return { status: "failed", message: "The payment didn't go through, so nothing was charged. You can try again." };
  return { status: "error", message: "We couldn't match this payment to your checkout. If money was taken, contact SEctOr and we'll sort it out." };
}

export async function registerBillingRoutes(app: FastifyInstance, opts: { gateway?: RazorpayGateway; config?: BillingConfig } = {}): Promise<void> {
  const config = opts.config ?? billingConfig();
  const gateway = opts.gateway ?? gatewayFromConfig(config);
  // Since the 20 Dec 2026 pricing nothing is sold online (SELF_SERVE_PURCHASES is empty): plans are paid by invoice.
  const onlinePayments = Boolean(config.razorpay && gateway) && SELF_SERVE_PURCHASES.length > 0;

  // What the plan page may offer. Never returns a secret: the key ID is public by design.
  app.get("/billing/options", { preHandler: authenticate }, async () => ({
    onlinePayments,
    livemode: config.razorpay?.livemode ?? false,
    gstRatePercent: GST_RATE_PERCENT,
    purchases: onlinePayments ? SELF_SERVE_PURCHASES : [],
  }));

  app.post("/billing/checkout", { preHandler: [authenticate, requireRole(["owner"])], config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (request, reply) => {
    const parsed = CheckoutSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: "invalid_input", message: "Choose Starter or monthly Growth, and your organization's state." });
    if (!gateway) return reply.status(503).send({ error: "online_payment_unavailable", message: "Online payment isn't switched on yet. Request an invoice instead." });
    try {
      const result = await startCheckout({ ...parsed.data, organizationId: request.auth!.organizationId, userId: request.auth!.userId, gateway, config });
      return reply.status(result.reused ? 200 : 201).send(result);
    } catch (error) {
      if (error instanceof BillingError) return reply.status(error.status).send({ error: error.code, message: error.message });
      request.log.error({ err: error }, "checkout failed");
      return reply.status(502).send({ error: "checkout_failed", message: "We couldn't start the payment. Nothing was charged. Try again, or request an invoice." });
    }
  });

  // Checkout's success callback. The browser's word is not enough: the signature proves Razorpay
  // issued these IDs together, and the payment itself is then read from Razorpay's API.
  app.post("/billing/verify", { preHandler: [authenticate, requireRole(["owner", "staff"])], config: { rateLimit: { max: 30, timeWindow: "10 minutes" } } }, async (request, reply) => {
    const parsed = VerifySchema.safeParse(request.body);
    if (!parsed.success || !config.razorpay || !gateway) return reply.status(400).send({ error: "invalid_input", message: "Invalid payment confirmation." });
    const auth = request.auth!;
    const own = await scopedDb(auth.organizationId).payments.findByOrderId(parsed.data.orderId);
    if (!own) {
      await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "payment_verify_foreign_or_unknown", result: "denied", detail: parsed.data.orderId });
      return reply.status(404).send({ error: "not_found", message: "Payment not found." });
    }
    if (!verifyRazorpayPaymentSignature(parsed.data, config.razorpay.keySecret)) {
      await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "payment_signature_invalid", result: "denied", detail: `payment=${own.id}` });
      return reply.status(400).send({ error: "invalid_signature", message: "This payment confirmation couldn't be verified. If money was taken, contact SEctOr." });
    }
    let payment;
    try { payment = await gateway.fetchPayment(parsed.data.paymentId); } catch (err) {
      request.log.warn({ err }, "razorpay payment fetch failed");
      return reply.status(202).send({ status: "pending", message: "Razorpay is still confirming this payment. Your plan switches on as soon as it does; you don't need to pay again." });
    }
    const outcome = await settlePayment({ orderId: parsed.data.orderId, payment, config, source: "checkout" });
    await notify(outcome, payment.id, request.log);
    const body = publicOutcome(outcome);
    return reply.status(body.status === "paid" ? 200 : 202).send(body);
  });

  // Razorpay webhooks: payment.captured / order.paid activate; payment.failed only sends a notice.
  // The signature is over the exact raw body, so this route gets its own JSON parser (scoped to it).
  await app.register(async (hooks) => {
    hooks.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => done(null, body));
    hooks.post("/billing/razorpay/webhook", { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } }, async (request, reply) => {
      const secret = config.razorpay?.webhookSecret;
      if (!secret) return reply.status(503).send({ error: "webhook_not_configured" });
      const raw = typeof request.body === "string" ? request.body : "";
      const signature = request.headers["x-razorpay-signature"];
      if (typeof signature !== "string" || !verifyRazorpayWebhookSignature(raw, signature, secret)) {
        await logSecurityEvent({ action: "razorpay_webhook_bad_signature", result: "denied" });
        return reply.status(400).send({ error: "invalid_signature" });
      }
      let event: { event?: string; payload?: { payment?: { entity?: unknown } } };
      try { event = JSON.parse(raw); } catch { return reply.status(400).send({ error: "invalid_body" }); }
      const kind = event.event ?? "";
      if (!["payment.captured", "order.paid", "payment.failed"].includes(kind)) return reply.status(200).send({ ignored: kind });
      let payment;
      try { payment = asRazorpayPayment(event.payload?.payment?.entity); } catch { return reply.status(200).send({ ignored: "no_payment" }); }
      if (!payment.orderId) return reply.status(200).send({ ignored: "no_order" });

      if (kind === "payment.failed") {
        const [row] = await rawDb.select().from(schema.payments).where(eq(schema.payments.providerOrderId, payment.orderId));
        if (row && row.status === "created") {
          await logSecurityEvent({ organizationId: row.organizationId, action: "payment_failed", result: "denied", detail: `payment=${row.id};razorpay_payment=${payment.id}` });
          try { await sendPaymentProblemEmail({ ...(await emailFor(row)), kind: "failed", attemptId: payment.id }); } catch (err) { request.log.error({ err }, "payment failed email failed"); }
        }
        return reply.status(200).send({ status: "noted" });
      }
      // Errors here return 500, so Razorpay retries; settlePayment is idempotent.
      const outcome = await settlePayment({ orderId: payment.orderId, payment, config, source: "webhook" });
      if (outcome.status === "unknown_order") await logSecurityEvent({ action: "razorpay_unknown_order", result: "error", detail: `order=${payment.orderId};razorpay_payment=${payment.id}` });
      await notify(outcome, payment.id, request.log);
      return reply.status(200).send({ status: outcome.status });
    });
  });

  app.get("/billing/payments", { preHandler: authenticate }, async (request) => scopedDb(request.auth!.organizationId).payments.list());

  // The GST invoice for a settled payment, as data; the web app renders and prints it.
  app.get("/billing/invoices/:id", { preHandler: authenticate }, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const row = await scopedDb(auth.organizationId).payments.findById(id);
    if (!row || row.status !== "paid" || !row.invoiceNumber) {
      if (!row) await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "invoice_not_found_or_foreign", result: "denied", detail: id });
      return reply.status(404).send({ error: "not_found", message: "Invoice not found." });
    }
    const [request_] = await rawDb.select().from(schema.planRequests).where(eq(schema.planRequests.id, row.planRequestId));
    const plan = (request_?.plan ?? "starter") as Plan;
    return {
      invoiceNumber: row.invoiceNumber, invoiceDate: row.invoicedAt, paidAt: row.paidAt, livemode: row.livemode,
      seller: row.seller, buyer: { name: row.buyerName, email: row.buyerEmail, gstin: row.buyerGstin, stateCode: row.buyerStateCode, stateName: gstStateName(row.buyerStateCode) },
      line: { description: `SEctOr ${PLAN_NAMES[plan]} plan${request_?.billingCycle === "monthly" ? " (one month)" : request_?.billingCycle === "one_time" ? " (one-time)" : ""}`,
        listPriceRupees: (request_?.invoiceSubtotal ?? 0) + (request_?.creditAmount ?? 0), creditRupees: request_?.creditAmount ?? 0 },
      gstRatePercent: GST_RATE_PERCENT,
      amounts: { taxablePaise: row.taxablePaise, cgstPaise: row.cgstPaise, sgstPaise: row.sgstPaise, igstPaise: row.igstPaise, totalPaise: row.totalPaise },
      razorpayPaymentId: row.providerPaymentId,
    };
  });
}
