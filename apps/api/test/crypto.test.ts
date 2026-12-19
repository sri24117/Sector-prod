import { afterEach, describe, expect, it } from "vitest";
import { decryptJson, encryptJson } from "../src/lib/crypto.js";

// Key rotation for stored credentials (audit 2026-12-19, finding H3).
const keyOf = (byte: number) => Buffer.alloc(32, byte).toString("base64");
const original = process.env.CREDENTIAL_ENCRYPTION_KEY;
afterEach(() => { process.env.CREDENTIAL_ENCRYPTION_KEY = original; delete process.env.CREDENTIAL_ENCRYPTION_KEY_PREVIOUS; });

describe("credential encryption", () => {
  it("round-trips with the current key", () => {
    process.env.CREDENTIAL_ENCRYPTION_KEY = keyOf(1);
    expect(decryptJson(encryptJson({ a: 1 }))).toEqual({ a: 1 });
  });
  it("reads rows written with the previous key during a rotation, and refuses without it", () => {
    process.env.CREDENTIAL_ENCRYPTION_KEY = keyOf(1);
    const old = encryptJson({ password: "x" });
    process.env.CREDENTIAL_ENCRYPTION_KEY = keyOf(2);
    expect(() => decryptJson(old)).toThrow();
    process.env.CREDENTIAL_ENCRYPTION_KEY_PREVIOUS = keyOf(1);
    expect(decryptJson(old)).toEqual({ password: "x" });
  });
  it("never decrypts with an unrelated key", () => {
    process.env.CREDENTIAL_ENCRYPTION_KEY = keyOf(1);
    const row = encryptJson({ password: "x" });
    process.env.CREDENTIAL_ENCRYPTION_KEY = keyOf(2); process.env.CREDENTIAL_ENCRYPTION_KEY_PREVIOUS = keyOf(3);
    expect(() => decryptJson(row)).toThrow();
  });
});
