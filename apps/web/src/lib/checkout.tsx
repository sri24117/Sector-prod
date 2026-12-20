"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPaise } from "@sector/shared/billing";
import { api } from "./api";

// Payments recorded by the API (apps/api/src/routes/billing.ts) and their GST invoices. Since the
// 20 Dec 2026 pricing every plan is paid by invoice, so the online checkout dialog was removed;
// this list still shows any online payment made before that.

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
