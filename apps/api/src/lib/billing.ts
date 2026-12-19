import { and, eq, inArray, sql } from "drizzle-orm";
import { planInForce, rawDb, schema } from "@sector/db";
import { isRazorpayTestKey, razorpayGateway, type RazorpayGateway, type RazorpayPayment } from "@sector/connectors";
import { PLAN_NAMES, normalizePlan, planRank, type BillingCycle, type Plan } from "@sector/shared/plans";
import { financialYear, gstBreakdown, gstStateName, invoiceNumber, isSelfServePurchase, isValidGstin } from "@sector/shared/billing";
import { transitionPlanRequestInTx, type Transaction } from "./plan-invoicing.js";

// Self-serve checkout (ADR-0006 update of 2026-12-19). The manual path is untouched: the public
// request form, the plan-request ops script and set-plan all work as before, and are the fallback
// whenever Razorpay is not configured or a payment needs a person to look at it.
//
// Money rule: nothing here activates a plan unless Razorpay says the payment for this exact order
// was captured for this exact amount, and that check, the plan request's paid/activated steps and
// the invoice number all commit together or not at all.

export const SELF_SERVE_NOTE = "Self-serve online checkout";
// An unpaid order older than this is not offered again: the Starter credit window is checked
// at payment time, so a stale quote should be recomputed instead of reused.
const REUSE_ORDER_MS = 30 * 60_000;

export interface SellerConfig {
  legalName: string; address: string; gstin: string; stateCode: string; sacCode: string; invoicePrefix: string;
  /** True only when every field is a real value. Required before live payments are allowed. */
  complete: boolean;
}
export interface BillingConfig {
  razorpay: { keyId: string; keySecret: string; webhookSecret: string | null; livemode: boolean } | null;
  /** Why online payment is off, when it is. */
  disabledReason: "not_configured" | "live_not_enabled" | "seller_incomplete" | null;
  seller: SellerConfig;
}

const PLACEHOLDER = (name: string) => `[set ${name}]`;

export function billingConfig(env: NodeJS.ProcessEnv = process.env): BillingConfig {
  const v = (name: string) => env[name]?.trim() || "";
  const gstin = v("SELLER_GSTIN").toUpperCase();
  const stateFromGstin = isValidGstin(gstin) ? gstin.slice(0, 2) : "";
  const seller: SellerConfig = {
    legalName: v("SELLER_LEGAL_NAME") || PLACEHOLDER("SELLER_LEGAL_NAME"),
    address: v("SELLER_ADDRESS") || PLACEHOLDER("SELLER_ADDRESS"),
    gstin: isValidGstin(gstin) ? gstin : PLACEHOLDER("SELLER_GSTIN"),
    // Test mode only: without a GSTIN, tax is split as if the seller were in Telangana (36).
    stateCode: stateFromGstin || "36",
    sacCode: v("INVOICE_SAC_CODE") || PLACEHOLDER("INVOICE_SAC_CODE"),
    invoicePrefix: /^[A-Z0-9]{1,5}$/.test(v("INVOICE_PREFIX")) ? v("INVOICE_PREFIX") : "SEC",
    complete: Boolean(v("SELLER_LEGAL_NAME") && v("SELLER_ADDRESS") && stateFromGstin && v("INVOICE_SAC_CODE")),
  };
  const keyId = v("RAZORPAY_KEY_ID"), keySecret = v("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) return { razorpay: null, disabledReason: "not_configured", seller };
  const livemode = !isRazorpayTestKey(keyId);
  // Live keys stay switched off until someone sets RAZORPAY_ALLOW_LIVE=true on purpose, and only
  // with full seller details, because a live payment issues a real tax invoice.
  if (livemode && env.RAZORPAY_ALLOW_LIVE !== "true") return { razorpay: null, disabledReason: "live_not_enabled", seller };
  if (livemode && !seller.complete) return { razorpay: null, disabledReason: "seller_incomplete", seller };
  return { razorpay: { keyId, keySecret, webhookSecret: v("RAZORPAY_WEBHOOK_SECRET") || null, livemode }, disabledReason: null, seller };
}

export function gatewayFromConfig(config: BillingConfig): RazorpayGateway | null {
  return config.razorpay ? razorpayGateway({ keyId: config.razorpay.keyId, keySecret: config.razorpay.keySecret }) : null;
}

export class BillingError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) { super(message); }
}

type Payment = typeof schema.payments.$inferSelect;

export interface CheckoutResult {
  paymentId: string; orderId: string; keyId: string; amountPaise: number; currency: "INR"; livemode: boolean;
  plan: Plan; billingCycle: BillingCycle; planName: string; creditRupees: number;
  taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number;
  prefill: { name: string; email: string }; organizationName: string; reused: boolean;
}

function checkoutResult(payment: Payment, request: typeof schema.planRequests.$inferSelect, keyId: string, reused: boolean): CheckoutResult {
  return {
    paymentId: payment.id, orderId: payment.providerOrderId, keyId, amountPaise: payment.totalPaise, currency: "INR", livemode: payment.livemode,
    plan: request.plan as Plan, billingCycle: request.billingCycle as BillingCycle, planName: PLAN_NAMES[request.plan as Plan], creditRupees: request.creditAmount,
    taxablePaise: payment.taxablePaise, cgstPaise: payment.cgstPaise, sgstPaise: payment.sgstPaise, igstPaise: payment.igstPaise,
    prefill: { name: request.contactName, email: payment.buyerEmail }, organizationName: payment.buyerName, reused,
  };
}

/**
 * Creates (or reuses) a Razorpay order for a signed-in owner. Runs in one transaction under the
 * same per-organization lock as manual invoicing, so two clicks can't create two credit claims.
 * The Razorpay call happens inside the transaction: if it fails, no plan request is left behind.
 */
export async function startCheckout(input: {
  organizationId: string; userId: string; plan: string; billingCycle: string;
  buyerStateCode?: string; buyerGstin?: string; gateway: RazorpayGateway; config: BillingConfig; now?: Date;
}): Promise<CheckoutResult> {
  const now = input.now ?? new Date();
  const rp = input.config.razorpay;
  if (!rp) throw new BillingError("online_payment_unavailable", "Online payment isn't switched on yet. Request an invoice instead.", 503);
  if (!isSelfServePurchase(input.plan, input.billingCycle)) throw new BillingError("not_self_serve", "Only Starter and monthly Growth can be paid online. Request an invoice for other plans.");
  const plan = input.plan as Plan, billingCycle = input.billingCycle as BillingCycle;

  const gstin = input.buyerGstin?.trim().toUpperCase() || null;
  if (gstin && !isValidGstin(gstin)) throw new BillingError("invalid_gstin", "That GSTIN doesn't look right. Check it, or leave it empty.");
  const stateCode = gstin ? gstin.slice(0, 2) : input.buyerStateCode ?? "";
  if (!gstStateName(stateCode)) throw new BillingError("state_required", "Choose your organization's state. It decides how GST is shown on the invoice.");
  if (gstin && input.buyerStateCode && input.buyerStateCode !== stateCode) throw new BillingError("state_mismatch", "The state doesn't match the GSTIN. The GSTIN's first two digits are its state code.");

  return rawDb.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`plan-invoice:${input.organizationId}`}))`);
    const [organization] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, input.organizationId)).for("update");
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, input.userId));
    if (!organization || !user) throw new BillingError("not_found", "Account not found.", 404);
    if (organization.readOnlyDemo) throw new BillingError("demo_read_only", "The sample account can't buy a plan.", 403);
    // A lapsed monthly plan counts as Free here too, so its owner can renew or buy again.
    const current = normalizePlan(planInForce(organization, now).plan);
    if (plan === "starter" && current !== "free") throw new BillingError("already_paid", "Your organization already has Starter or a higher plan.", 409);
    if (planRank(current) > planRank(plan)) throw new BillingError("already_higher", `Your organization is on ${PLAN_NAMES[current]}, which already includes ${PLAN_NAMES[plan]}.`, 409);

    // Open self-serve checkouts for this organization: reuse a fresh identical one, abandon the rest.
    const open = await tx.select({ payment: schema.payments, request: schema.planRequests }).from(schema.payments)
      .innerJoin(schema.planRequests, eq(schema.planRequests.id, schema.payments.planRequestId))
      .where(and(eq(schema.payments.organizationId, input.organizationId), eq(schema.payments.status, "created"), eq(schema.planRequests.status, "invoiced")));
    for (const row of open) {
      const same = row.request.plan === plan && row.request.billingCycle === billingCycle && row.payment.buyerStateCode === stateCode &&
        row.payment.buyerGstin === gstin && row.payment.livemode === rp.livemode && now.getTime() - row.payment.createdAt.getTime() < REUSE_ORDER_MS;
      if (same) return checkoutResult(row.payment, row.request, rp.keyId, true);
      // If this old order is paid later anyway, settlePayment() marks it for review instead of activating.
      await tx.update(schema.payments).set({ status: "abandoned", updatedAt: now }).where(eq(schema.payments.id, row.payment.id));
      await transitionPlanRequestInTx(tx, { requestId: row.request.id, action: "declined", organizationId: input.organizationId, now });
    }

    const [created] = await tx.insert(schema.planRequests).values({
      organizationId: input.organizationId, organizationName: organization.name, contactName: user.name, email: user.email,
      plan, billingCycle, notes: SELF_SERVE_NOTE,
    }).returning();
    // The same quote() as manual invoicing: Growth gets the one-time Starter credit when eligible.
    const request = await transitionPlanRequestInTx(tx, { requestId: created!.id, action: "invoiced", organizationId: input.organizationId, now });
    const tax = gstBreakdown(request.invoiceSubtotal!, stateCode, input.config.seller.stateCode);

    const order = await input.gateway.createOrder({
      amountPaise: tax.totalPaise, receipt: request.id,
      notes: { planRequestId: request.id, organizationId: input.organizationId, plan, billingCycle },
    });
    if (order.amount !== tax.totalPaise || order.currency !== "INR") throw new BillingError("order_mismatch", "Razorpay returned a different amount. Nothing was charged.", 502);

    const [payment] = await tx.insert(schema.payments).values({
      organizationId: input.organizationId, planRequestId: request.id, providerOrderId: order.id, livemode: rp.livemode,
      taxablePaise: tax.taxablePaise, cgstPaise: tax.cgstPaise, sgstPaise: tax.sgstPaise, igstPaise: tax.igstPaise, totalPaise: tax.totalPaise,
      buyerName: organization.name, buyerEmail: user.email, buyerGstin: gstin, buyerStateCode: stateCode,
    }).returning();
    await tx.insert(schema.securityEventLog).values({ organizationId: input.organizationId, userId: input.userId, action: "checkout_started", result: "success",
      detail: `payment=${payment!.id};order=${order.id};plan=${plan};amount_paise=${tax.totalPaise};livemode=${rp.livemode}` });
    return checkoutResult(payment!, request, rp.keyId, false);
  });
}

async function allocateInvoiceNumber(tx: Transaction, prefix: string, at: Date): Promise<string> {
  const fy = financialYear(at);
  const series = `${prefix}/${fy}`;
  const [row] = await tx.insert(schema.invoiceCounters).values({ series, lastNumber: 1 })
    .onConflictDoUpdate({ target: schema.invoiceCounters.series, set: { lastNumber: sql`${schema.invoiceCounters.lastNumber} + 1` } })
    .returning({ lastNumber: schema.invoiceCounters.lastNumber });
  return invoiceNumber(prefix, fy, row!.lastNumber);
}

export type SettleOutcome =
  | { status: "paid"; payment: Payment; alreadyPaid: boolean }
  | { status: "needs_review"; payment: Payment; reason: string }
  | { status: "pending" | "failed" | "unknown_order" | "mismatch"; reason: string };

/**
 * Records a captured payment. Safe to call any number of times, from the checkout callback and
 * from webhooks in any order: the payment row is locked, and a paid row is never processed again.
 * `payment` must come from Razorpay itself (a signed webhook body or the API), never from the browser.
 */
export async function settlePayment(input: { orderId: string; payment: RazorpayPayment; config: BillingConfig; now?: Date; source: "checkout" | "webhook" }): Promise<SettleOutcome> {
  const now = input.now ?? new Date();
  const p = input.payment;
  if (p.orderId !== input.orderId) return { status: "mismatch", reason: "Payment belongs to a different order." };

  const log = (organizationId: string | null, action: string, result: "success" | "denied" | "error", detail: string) =>
    rawDb.insert(schema.securityEventLog).values({ organizationId, action, result, detail: `${detail};source=${input.source}` });

  try {
    return await rawDb.transaction(async (tx): Promise<SettleOutcome> => {
      const [row] = await tx.select().from(schema.payments).where(and(eq(schema.payments.provider, "razorpay"), eq(schema.payments.providerOrderId, input.orderId))).for("update");
      if (!row) return { status: "unknown_order", reason: "No SEctOr checkout has this order ID." };
      if (row.status === "paid") {
        if (row.providerPaymentId === p.id) return { status: "paid", payment: row, alreadyPaid: true };
        // A second captured payment on an order we already settled: money to refund, never a second activation.
        await tx.insert(schema.securityEventLog).values({ organizationId: row.organizationId, action: "payment_duplicate_on_order", result: "error", detail: `payment=${row.id};razorpay_payment=${p.id};source=${input.source}` });
        return { status: "needs_review", payment: row, reason: "A second payment was made on an order that was already paid. Refund it from the Razorpay dashboard." };
      }
      if (p.status === "failed") return { status: "failed", reason: "Razorpay reports the payment failed." };
      if (p.status !== "captured") return { status: "pending", reason: `Razorpay reports the payment as ${p.status}.` };
      if (p.amount !== row.totalPaise || p.currency !== row.currency) {
        throw new SettleReview(row.id, `Captured amount ${p.amount} ${p.currency} differs from the order's ${row.totalPaise} ${row.currency}.`);
      }
      if (row.status !== "created") throw new SettleReview(row.id, `Payment arrived for a checkout that was ${row.status}.`);

      await transitionPlanRequestInTx(tx, { requestId: row.planRequestId, action: "paid", organizationId: row.organizationId, now });
      await transitionPlanRequestInTx(tx, { requestId: row.planRequestId, action: "activated", organizationId: row.organizationId, now });
      const seller = input.config.seller;
      const number = await allocateInvoiceNumber(tx, seller.invoicePrefix, now);
      const [paid] = await tx.update(schema.payments).set({
        status: "paid", providerPaymentId: p.id, paidAt: now, invoiceNumber: number, invoicedAt: now, updatedAt: now,
        seller: { legalName: seller.legalName, address: seller.address, gstin: seller.gstin, stateCode: seller.stateCode, sacCode: seller.sacCode, testMode: !row.livemode, complete: seller.complete },
      }).where(eq(schema.payments.id, row.id)).returning();
      await tx.insert(schema.securityEventLog).values({ organizationId: row.organizationId, action: "payment_captured", result: "success",
        detail: `payment=${row.id};razorpay_payment=${p.id};invoice=${number};amount_paise=${p.amount};source=${input.source}` });
      return { status: "paid", payment: paid!, alreadyPaid: false };
    });
  } catch (error) {
    // Anything that stops activation after money was captured (expired Starter credit, a plan
    // changed in the meantime, an amount mismatch) leaves the payment for a person to resolve:
    // activate by hand with the ops script, or refund in the Razorpay dashboard.
    const paymentRowId = error instanceof SettleReview ? error.paymentRowId : null;
    const reason = error instanceof Error ? error.message : "Activation failed.";
    const [row] = paymentRowId
      ? await rawDb.select().from(schema.payments).where(eq(schema.payments.id, paymentRowId))
      : await rawDb.select().from(schema.payments).where(and(eq(schema.payments.provider, "razorpay"), eq(schema.payments.providerOrderId, input.orderId)));
    if (!row) throw error;
    const [updated] = await rawDb.update(schema.payments)
      .set({ status: "needs_review", reviewReason: reason.slice(0, 500), providerPaymentId: p.id, updatedAt: now })
      .where(and(eq(schema.payments.id, row.id), inArray(schema.payments.status, ["created", "abandoned", "needs_review"]))).returning();
    await log(row.organizationId, "payment_needs_review", "error", `payment=${row.id};razorpay_payment=${p.id};reason=${reason.slice(0, 200)}`);
    return { status: "needs_review", payment: updated ?? row, reason };
  }
}

class SettleReview extends Error {
  constructor(readonly paymentRowId: string, message: string) { super(message); }
}
