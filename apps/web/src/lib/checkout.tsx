"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { GST_STATES, formatPaise, isValidGstin } from "@sector/shared/billing";
import { PLAN_NAMES, PLAN_PRICES, type Plan } from "@sector/shared/plans";
import { api, ApiError } from "./api";
import { Message, type Me } from "./ui";

// Self-serve payment for Starter and monthly Growth (apps/api/src/routes/billing.ts). Card, UPI
// and bank details go into Razorpay's own checkout window; this page never sees them.

export interface BillingOptions { onlinePayments: boolean; livemode: boolean; gstRatePercent: number; purchases: { plan: Plan; billingCycle: string }[] }
interface Checkout {
  paymentId: string; orderId: string; keyId: string; amountPaise: number; currency: "INR"; livemode: boolean; planName: string; creditRupees: number;
  taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; prefill: { name: string; email: string }; organizationName: string;
}
interface Outcome { status: "paid" | "needs_review" | "pending" | "failed" | "error"; message: string; paymentId?: string }
interface RazorpayResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RazorpayInstance { open(): void; on(event: "payment.failed", handler: (response: { error?: { description?: string } }) => void): void }
declare global { interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance } }

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    const script = existing ?? Object.assign(document.createElement("script"), { src: SCRIPT, async: true });
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("Razorpay could not be loaded.")), { once: true });
    if (!existing) document.body.appendChild(script);
  });
}

export function CheckoutModal({ plan, me, options, onClose, onInvoiceInstead, onPaid }: {
  plan: "starter" | "growth"; me: Me; options: BillingOptions; onClose: () => void; onInvoiceInstead: () => void; onPaid: () => void;
}) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [stateCode, setStateCode] = useState(""), [gstin, setGstin] = useState("");
  const [step, setStep] = useState<"details" | "starting" | "paying" | "confirming" | "done">("details");
  const [error, setError] = useState<string | null>(null), [outcome, setOutcome] = useState<Outcome | null>(null);
  const billingCycle = plan === "starter" ? "one_time" : "monthly";
  const base = PLAN_PRICES[plan][billingCycle]!;
  const gstinValue = gstin.trim().toUpperCase();
  const gstinState = isValidGstin(gstinValue) ? gstinValue.slice(0, 2) : "";

  useEffect(() => { dialogRef.current?.querySelector<HTMLElement>("select, input, button")?.focus(); }, []);
  useEffect(() => { if (gstinState) setStateCode(gstinState); }, [gstinState]);
  const busy = step === "starting" || step === "paying" || step === "confirming";

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (gstinValue && !gstinState) { setError("That GSTIN doesn't look right. Check it, or leave it empty."); return; }
    setError(null); setStep("starting");
    let checkout: Checkout;
    try {
      [checkout] = await Promise.all([
        api<Checkout>("/billing/checkout", { method: "POST", body: { plan, billingCycle, buyerStateCode: stateCode, buyerGstin: gstinValue || undefined }, signal: AbortSignal.timeout(20_000) }),
        loadRazorpay(),
      ]);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "We couldn't start the payment. Nothing was charged. Check your connection and try again.");
      setStep("details"); return;
    }
    setStep("paying");
    const razorpay = new window.Razorpay!({
      key: checkout.keyId, order_id: checkout.orderId, amount: checkout.amountPaise, currency: checkout.currency,
      name: "SEctOr", description: `${checkout.planName} plan`, prefill: { name: checkout.prefill.name, email: checkout.prefill.email },
      notes: { organization: checkout.organizationName }, theme: { color: "#087A50" },
      modal: { ondismiss: () => setStep((s) => (s === "paying" ? "details" : s)) },
      handler: async (response: RazorpayResponse) => {
        setStep("confirming");
        try {
          const result = await api<Outcome>("/billing/verify", { method: "POST", body: { orderId: response.razorpay_order_id, paymentId: response.razorpay_payment_id, signature: response.razorpay_signature }, signal: AbortSignal.timeout(30_000) });
          setOutcome(result);
          if (result.status === "paid") onPaid();
        } catch (cause) {
          setOutcome({ status: "pending", message: cause instanceof ApiError ? cause.message : "Your payment went to Razorpay. We're still confirming it; your plan switches on as soon as we do, and you don't need to pay again." });
        }
        setStep("done");
      },
    });
    razorpay.on("payment.failed", (response) => { setError(response.error?.description ? `${response.error.description} Nothing was charged.` : "The payment didn't go through. Nothing was charged."); });
    razorpay.open();
  }

  return <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="modal-card" ref={dialogRef}>
      <button type="button" className="modal-dismiss" aria-label="Close payment" onClick={onClose} disabled={busy}>×</button>
      {step === "done" && outcome ? <div aria-live="polite">
        <h2 className="headline" id={`${id}-title`} style={{ fontSize: "24px" }}>{outcome.status === "paid" ? `You're on ${PLAN_NAMES[plan]}` : outcome.status === "failed" ? "Payment didn't go through" : "Payment received"}</h2>
        <p className="prose" style={{ marginTop: "var(--s-3)" }}>{outcome.message}</p>
        <div className="actions">
          {outcome.status === "paid" && outcome.paymentId && <Link className="btn" href={`/billing/invoice/${outcome.paymentId}`}>View GST invoice</Link>}
          <button type="button" className={outcome.status === "paid" ? "btn btn-quiet" : "btn"} onClick={onClose}>Done</button>
        </div>
      </div> : <form onSubmit={pay}>
        <h2 className="headline" id={`${id}-title`} style={{ fontSize: "24px" }}>{plan === "starter" ? "Get Starter Audit & Fix" : "Move to Growth"}</h2>
        <p className="prose" style={{ marginTop: "var(--s-2)" }}>
          <strong>₹{base.toLocaleString("en-IN")} + {options.gstRatePercent}% GST</strong> {plan === "starter" ? "once" : "for one month"}.
          {plan === "growth" && " If you bought Starter in the last 30 days, the ₹1,999 credit comes off automatically."}
        </p>
        {!options.livemode && <p className="notice notice-attention small" role="note">Test mode: use Razorpay&apos;s test card or UPI ID. No real money moves.</p>}
        <label className="field"><span className="field-label">Your organization&apos;s state</span>
          <select className="input" value={stateCode} onChange={(e) => setStateCode(e.target.value)} required disabled={!!gstinState || busy}>
            <option value="" disabled>Choose a state</option>
            {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
          <span className="field-hint small muted">Decides whether the invoice shows CGST and SGST, or IGST.</span>
        </label>
        <label className="field"><span className="field-label">GSTIN (optional)</span>
          <input className="input" value={gstin} onChange={(e) => setGstin(e.target.value)} maxLength={15} autoComplete="off" placeholder="Leave empty if you aren't registered" disabled={busy} />
          <span className="field-hint small muted">Add it to get a business (B2B) invoice for input tax credit.</span>
        </label>
        <p className="small muted">The invoice is made out to {me.organizationName} and emailed to {me.email}.</p>
        <Message text={error} />
        <div className="actions">
          <button type="submit" className="btn btn-block" disabled={busy || !stateCode}>{step === "starting" ? "Opening Razorpay…" : step === "paying" ? "Waiting for Razorpay…" : step === "confirming" ? "Confirming payment…" : "Pay with Razorpay"}</button>
        </div>
        <p className="small" style={{ marginTop: "var(--s-4)" }}>Prefer to pay by bank transfer? <button type="button" className="link-button" onClick={onInvoiceInstead} disabled={busy}>Request an invoice instead</button></p>
      </form>}
    </div>
  </div>;
}

export interface PaymentRow { id: string; status: string; totalPaise: number; invoiceNumber: string | null; livemode: boolean; paidAt: string | null; createdAt: string }

/** Payments and their GST invoices, newest first. Unpaid checkouts are left out. */
export function PaymentHistory() {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  useEffect(() => { api<PaymentRow[]>("/billing/payments").then(setRows).catch(() => setRows([])); }, []);
  const shown = (rows ?? []).filter((r) => r.status === "paid" || r.status === "needs_review");
  if (!shown.length) return null;
  return <ul className="list" aria-label="Payments and invoices">{shown.map((r) => <li key={r.id} className="list-row" style={{ display: "flex", justifyContent: "space-between", gap: "var(--s-3)" }}>
    <span>{formatPaise(r.totalPaise)} · {new Date(r.paidAt ?? r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}{!r.livemode && " · test"}</span>
    {r.status === "paid" && r.invoiceNumber ? <Link href={`/billing/invoice/${r.id}`}>Invoice {r.invoiceNumber}</Link> : <span className="muted">Being confirmed by our team</span>}
  </li>)}</ul>;
}
