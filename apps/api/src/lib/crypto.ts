import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM for credentials at rest (docs/security/security.md). The key comes
// from CREDENTIAL_ENCRYPTION_KEY (32 bytes, base64). No key => refuse, never a
// silent plaintext fallback.
function parseKey(name: string, raw: string): Buffer {
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes, base64-encoded`);
  return buf;
}
function key(): Buffer {
  const raw = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (!raw) throw new Error("CREDENTIAL_ENCRYPTION_KEY is not set");
  return parseKey("CREDENTIAL_ENCRYPTION_KEY", raw);
}
// Key rotation: set the new key as CREDENTIAL_ENCRYPTION_KEY and the old one as
// CREDENTIAL_ENCRYPTION_KEY_PREVIOUS. Old rows still decrypt; anything saved again
// (a reconnect) is written with the new key. Remove the previous key once nothing uses it.
function previousKey(): Buffer | null {
  const raw = process.env.CREDENTIAL_ENCRYPTION_KEY_PREVIOUS;
  return raw ? parseKey("CREDENTIAL_ENCRYPTION_KEY_PREVIOUS", raw) : null;
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

function decryptWith(k: Buffer, payload: string): string {
  const [iv, tag, enc] = payload.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", k, iv!);
  d.setAuthTag(tag!);
  return Buffer.concat([d.update(enc!), d.final()]).toString("utf8");
}

export function decryptJson<T>(payload: string): T {
  try {
    return JSON.parse(decryptWith(key(), payload)) as T;
  } catch (err) {
    // GCM authentication fails with the wrong key, so a rotated row is tried once with the previous key.
    const previous = previousKey();
    if (!previous) throw err;
    return JSON.parse(decryptWith(previous, payload)) as T;
  }
}
