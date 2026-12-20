// Self-serve checkout rules shared by the API (what may be charged) and the web app (what is shown).
// No imports except plans.ts, so the web app can load this file directly (`@sector/shared/billing`).
// Money is integer paise everywhere in this file. Plan prices in plans.ts are whole rupees.
import type { BillingCycle, Plan } from "@sector/shared/plans";

/**
 * The purchases a buyer can pay for online. Empty since the 20 Dec 2026 pricing: every plan is paid
 * by invoice (NEFT, RTGS or UPI), with no card payments and no auto-renewal. The Razorpay checkout
 * code stays in place but cannot be reached while this list is empty.
 */
export const SELF_SERVE_PURCHASES: readonly { plan: Plan; billingCycle: BillingCycle }[] = [];
export function isSelfServePurchase(plan: string, billingCycle: string): boolean {
  return SELF_SERVE_PURCHASES.some((p) => p.plan === plan && p.billingCycle === billingCycle);
}

// HUMAN DECISION REQUIRED (confirm with the CA): 18% is the standard GST rate for software
// and online services. The product copy already says "+ 18% GST".
export const GST_RATE_PERCENT = 18;

// GST state codes, used for place of supply and the first two digits of a GSTIN.
export const GST_STATES: readonly { code: string; name: string }[] = [
  { code: "01", name: "Jammu and Kashmir" }, { code: "02", name: "Himachal Pradesh" }, { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" }, { code: "05", name: "Uttarakhand" }, { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" }, { code: "08", name: "Rajasthan" }, { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" }, { code: "11", name: "Sikkim" }, { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" }, { code: "14", name: "Manipur" }, { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" }, { code: "17", name: "Meghalaya" }, { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" }, { code: "20", name: "Jharkhand" }, { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" }, { code: "23", name: "Madhya Pradesh" }, { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu" }, { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" }, { code: "30", name: "Goa" }, { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" }, { code: "33", name: "Tamil Nadu" }, { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman and Nicobar Islands" }, { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" }, { code: "38", name: "Ladakh" },
];
export function gstStateName(code: string): string | null {
  return GST_STATES.find((s) => s.code === code)?.name ?? null;
}

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Format, known state code and check digit. It does not prove the GSTIN is registered or active. */
export function isValidGstin(raw: string): boolean {
  const gstin = raw.trim().toUpperCase();
  if (!GSTIN_SHAPE.test(gstin) || !gstStateName(gstin.slice(0, 2))) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(gstin[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

export interface TaxBreakdown {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  intraState: boolean;
}

/**
 * GST on a rupee subtotal. Same state as the seller: CGST + SGST, half each.
 * Any other state: IGST. Rounded once on the total tax, to the paisa.
 */
export function gstBreakdown(subtotalRupees: number, buyerStateCode: string, sellerStateCode: string, ratePercent = GST_RATE_PERCENT): TaxBreakdown {
  if (!Number.isInteger(subtotalRupees) || subtotalRupees < 0) throw new Error("Subtotal must be a whole, non-negative rupee amount.");
  const taxablePaise = subtotalRupees * 100;
  const gst = Math.round((taxablePaise * ratePercent) / 100);
  const intraState = buyerStateCode === sellerStateCode;
  const cgstPaise = intraState ? Math.floor(gst / 2) : 0;
  const sgstPaise = intraState ? gst - cgstPaise : 0;
  const igstPaise = intraState ? 0 : gst;
  return { taxablePaise, cgstPaise, sgstPaise, igstPaise, totalPaise: taxablePaise + gst, intraState };
}

/** "26-27" for any date from 1 April 2026 to 31 March 2027, in India time. */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60_000);
  const startYear = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${String(startYear % 100).padStart(2, "0")}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/** GST invoice numbers: at most 16 characters, one consecutive series per financial year. */
export function invoiceNumber(prefix: string, fy: string, sequence: number): string {
  const value = `${prefix}/${fy}/${String(sequence).padStart(4, "0")}`;
  if (!/^[A-Z0-9]{1,5}$/.test(prefix) || value.length > 16) throw new Error("Invoice prefix must be 1-5 capital letters or digits.");
  return value;
}

export function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
