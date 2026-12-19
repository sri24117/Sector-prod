import { describe, expect, it } from "vitest";
import { financialYear, gstBreakdown, invoiceNumber, isSelfServePurchase, isValidGstin } from "../src/billing.js";

describe("self-serve billing rules", () => {
  it("allows only Starter once and monthly Growth online", () => {
    expect(isSelfServePurchase("starter", "one_time")).toBe(true);
    expect(isSelfServePurchase("growth", "monthly")).toBe(true);
    for (const [plan, cycle] of [["growth", "annual"], ["pro", "monthly"], ["max", "monthly"], ["free", "one_time"]]) expect(isSelfServePurchase(plan!, cycle!)).toBe(false);
  });

  it("splits GST into CGST + SGST in the seller's state and IGST elsewhere, in paise", () => {
    expect(gstBreakdown(1999, "36", "36")).toEqual({ taxablePaise: 199_900, cgstPaise: 17_991, sgstPaise: 17_991, igstPaise: 0, totalPaise: 235_882, intraState: true });
    expect(gstBreakdown(4000, "27", "36")).toEqual({ taxablePaise: 400_000, cgstPaise: 0, sgstPaise: 0, igstPaise: 72_000, totalPaise: 472_000, intraState: false });
    expect(gstBreakdown(5999, "36", "36").totalPaise).toBe(707_882);
    expect(() => gstBreakdown(19.5, "36", "36")).toThrow();
  });

  it("checks a GSTIN's shape, state code and check digit", () => {
    expect(isValidGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(isValidGstin(" 27aapfu0939f1zv ")).toBe(true);
    expect(isValidGstin("27AAPFU0939F1ZA")).toBe(false); // wrong check digit
    expect(isValidGstin("99AAPFU0939F1ZV")).toBe(false); // unknown state
    expect(isValidGstin("27AAPFU0939F1Z")).toBe(false);
  });

  it("numbers invoices per Indian financial year, at most 16 characters", () => {
    expect(financialYear(new Date("2026-03-31T18:29:59Z"))).toBe("25-26"); // 23:59 IST on 31 March
    expect(financialYear(new Date("2026-03-31T18:30:00Z"))).toBe("26-27"); // 00:00 IST on 1 April
    expect(financialYear(new Date("2099-12-01T00:00:00Z"))).toBe("99-00");
    expect(invoiceNumber("SEC", "26-27", 7)).toBe("SEC/26-27/0007");
    expect(invoiceNumber("ABCDE", "26-27", 12345)).toHaveLength(16);
    expect(() => invoiceNumber("sec", "26-27", 1)).toThrow();
    expect(() => invoiceNumber("ABCDE", "26-27", 123456)).toThrow();
  });
});
