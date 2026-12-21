"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { formatPaise, gstStateName } from "@sector/shared/billing";
import { api, ApiError } from "../../../../lib/api";

// Printable GST tax invoice for a settled online payment (GET /billing/invoices/:id). Seller
// details are the ones copied onto the payment when it was settled, never today's config.
interface Invoice {
  invoiceNumber: string; invoiceDate: string; livemode: boolean; razorpayPaymentId: string | null; gstRatePercent: number;
  seller: { legalName: string; address: string; gstin: string; stateCode: string; sacCode: string; testMode: boolean; complete: boolean } | null;
  buyer: { name: string; email: string; gstin: string | null; stateCode: string; stateName: string | null };
  line: { description: string; listPriceRupees: number; creditRupees: number };
  amounts: { taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number };
}

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const [invoice, setInvoice] = useState<Invoice | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Invoice>(`/billing/invoices/${encodeURIComponent(id)}`).then(setInvoice).catch((cause) => {
      setError(cause instanceof ApiError && cause.status === 401 ? "Log in to see this invoice." : cause instanceof ApiError ? cause.message : "Could not load the invoice.");
    });
  }, [id]);
  if (error) return <main className="page page-narrow"><h1 className="headline">Invoice unavailable</h1><p role="alert">{error}</p><p><Link href="/plan">Back to your plan</Link></p></main>;
  if (!invoice) return <main className="page page-narrow"><p className="muted" role="status">Loading invoice…</p></main>;
  const { seller, buyer, amounts } = invoice;
  const half = invoice.gstRatePercent / 2;
  const row = (label: string, value: string, strong = false) => <tr><td>{label}</td><td style={{ textAlign: "right", fontWeight: strong ? 600 : undefined }}>{value}</td></tr>;
  return <main className="page page-narrow invoice">
    <div className="actions no-print"><Link href="/plan">← Back to your plan</Link><button className="btn btn-quiet" onClick={() => window.print()}>Print or save as PDF</button></div>
    {(!invoice.livemode || seller?.testMode) && <p className="notice notice-attention" role="note"><strong>TEST MODE.</strong> No money moved. This is not a tax invoice.</p>}
    <h1 className="headline" style={{ fontSize: "28px" }}>Tax invoice</h1>
    <table className="invoice-meta"><tbody>
      {row("Invoice number", invoice.invoiceNumber)}
      {row("Invoice date", new Date(invoice.invoiceDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }))}
      {row("Place of supply", `${buyer.stateName ?? gstStateName(buyer.stateCode) ?? buyer.stateCode} (${buyer.stateCode})`)}
      {invoice.razorpayPaymentId && row("Payment reference", invoice.razorpayPaymentId)}
    </tbody></table>
    <div className="invoice-parties">
      <section><h2 className="section-heading">From</h2><p><strong>{seller?.legalName}</strong><br />{seller?.address}<br />GSTIN: {seller?.gstin}</p></section>
      <section><h2 className="section-heading">Billed to</h2><p><strong>{buyer.name}</strong><br />{buyer.email}<br />{buyer.gstin ? `GSTIN: ${buyer.gstin}` : "Unregistered (no GSTIN)"}</p></section>
    </div>
    <table className="invoice-lines"><thead><tr><th>Description</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead><tbody>
      <tr><td>{invoice.line.description}<br /><span className="small muted">SAC {seller?.sacCode}</span></td><td style={{ textAlign: "right" }}>{formatPaise(invoice.line.listPriceRupees * 100)}</td></tr>
      {invoice.line.creditRupees > 0 && row("Starter launch credit", `− ${formatPaise(invoice.line.creditRupees * 100)}`)}
      {row("Taxable value", formatPaise(amounts.taxablePaise))}
      {amounts.igstPaise > 0 ? row(`IGST @ ${invoice.gstRatePercent}%`, formatPaise(amounts.igstPaise)) : <>{row(`CGST @ ${half}%`, formatPaise(amounts.cgstPaise))}{row(`SGST @ ${half}%`, formatPaise(amounts.sgstPaise))}</>}
      {row("Total paid", formatPaise(amounts.totalPaise), true)}
    </tbody></table>
    <p className="small muted">Paid online through Razorpay. Tax is not payable on reverse charge.</p>
  </main>;
}
