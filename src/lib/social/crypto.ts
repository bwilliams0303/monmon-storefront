// Encrypts the Instagram token at rest (instagram_auth.token_encrypted). Runs inside the sync Lambda
// as well as Next.js, so: no "server-only", no "@/" imports.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const INFO = "instagram-token";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** AES-256 key derived from PASSWORD_RESET_SECRET with HKDF-SHA256, so this key is never the secret itself. */
function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), INFO, 32));
}

/** AES-256-GCM. Returns base64 of iv (12 bytes) + auth tag (16 bytes) + ciphertext. */
export function encryptToken(token: string, secret: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

/** Throws a plain Error (never containing the data) when the value is damaged or the secret changed. */
export function decryptToken(stored: string, secret: string): string {
  const raw = Buffer.from(stored, "base64");
  if (raw.length <= IV_BYTES + TAG_BYTES) throw new Error("The stored Instagram token is damaged");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), raw.subarray(0, IV_BYTES));
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("The stored Instagram token could not be decrypted");
  }
}

/** SHA-256 hex of the seed secret, to tell a newly set secret from one already adopted. */
export function hashSeed(seed: string): string {
  return createHash("sha256").update(seed).digest("hex");
}
