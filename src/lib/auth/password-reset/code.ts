import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const CODE_LENGTH = 8;

/** 8 random digits (leading zeros kept), from a CSPRNG. */
export function generateCode(): string {
  return String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
}

/**
 * HMAC-SHA256 (hex) of the code keyed with the server secret. The email is part of the
 * message so a code is only ever valid for the address it was sent to. Only this hash is stored.
 */
export function hashCode(secret: string, email: string, code: string): string {
  return createHmac("sha256", secret).update(`${email}\n${code}`).digest("hex");
}

/** Constant-time check of a submitted code against the stored hash. A blank or garbled hash never matches. */
export function codeMatches(secret: string, email: string, code: string, storedHash: string): boolean {
  const expected = Buffer.from(hashCode(secret, email, code), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return expected.length === stored.length && timingSafeEqual(expected, stored);
}
