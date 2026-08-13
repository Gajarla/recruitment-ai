import crypto from "node:crypto";
import { CONFIG } from "./config";

// Field-level encryption at rest for candidate PII (resume text, email, phone) and JD text.
// AES-256-GCM: a random IV per value, plus an auth tag that detects tampering. Encrypted values
// are stored as "enc:v1:<iv>:<authTag>:<ciphertext>" (all base64) right in the existing TEXT
// columns — transparent to every caller, since encryption/decryption happens at the tracker-db.ts
// row-mapping boundary, not scattered through route handlers or the AI matching code.
const PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";

function getKey(): Buffer | null {
  if (!CONFIG.ENCRYPTION_KEY) return null;
  const key = Buffer.from(CONFIG.ENCRYPTION_KEY, "hex");
  if (key.length !== 32) {
    throw new Error("ENCRYPTION_KEY must be a 64-character hex string (32 bytes). Generate one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");
  }
  return key;
}

/** A deterministic, non-reversible fingerprint for values that must stay both encrypted at rest
 *  AND exact-match searchable — user login email is the case: `encryptField()` uses a random IV
 *  per call, so the *same* email encrypts to a *different* ciphertext every time, which makes
 *  `WHERE email = ?` impossible against an encrypted column. This "blind index" solves that: HMAC
 *  the normalized value with the same server secret used for encryption, store the hash alongside
 *  the encrypted value, and look up by the hash instead. HMAC (not a bare hash) so the fingerprint
 *  itself can't be brute-forced/rainbow-tabled without knowing ENCRYPTION_KEY. Falls back to a
 *  lowercase-trim no-op when no key is configured, matching encryptField's own no-op behavior. */
export function hashForLookup(value: string): string {
  const key = getKey();
  const normalized = value.trim().toLowerCase();
  if (!key) return normalized;
  return crypto.createHmac("sha256", key).update(normalized).digest("hex");
}

let warnedNotConfigured = false;

/** Encrypts a value for storage. Passes through unchanged (no-op) if ENCRYPTION_KEY isn't set —
 *  with a loud recurring warning, so data isn't silently left unencrypted without anyone noticing. */
export function encryptField(plain: string | null): string | null {
  if (plain == null) return plain;
  const key = getKey();
  if (!key) {
    if (!warnedNotConfigured) {
      console.warn(
        "[crypto] ENCRYPTION_KEY is not set — candidate PII (resumes, email, phone) and JD text are " +
          "being stored UNENCRYPTED. Set ENCRYPTION_KEY in .env to enable encryption at rest."
      );
      warnedNotConfigured = true;
    }
    return plain;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/** Decrypts a value read from storage. Values without the "enc:v1:" prefix are returned as-is —
 *  either genuinely unencrypted (ENCRYPTION_KEY was never configured) or plaintext left over from
 *  before encryption was turned on; either way, the app keeps working rather than corrupting data. */
export function decryptField(stored: string | null): string | null {
  if (stored == null || !stored.startsWith(PREFIX)) return stored;
  const key = getKey();
  if (!key) {
    // Encrypted data exists but the key to read it is missing — this is a real configuration
    // error, not a "just store it plain" situation, so it's surfaced rather than silently returning ciphertext.
    throw new Error("Encrypted data found but ENCRYPTION_KEY is not set — cannot decrypt. Check .env.");
  }
  const [ivB64, authTagB64, ciphertextB64] = stored.slice(PREFIX.length).split(":");
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(ciphertextB64, "base64")), decipher.final()]);
  return plain.toString("utf8");
}
