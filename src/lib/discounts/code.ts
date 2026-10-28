// Code text rules and the messages shown for a refused code. No database or server-only imports,
// so the cart cookie parser and client code can use it.

/** The longest code a customer can type (the admin allows 3 to 20 letters and numbers). */
export const DISCOUNT_CODE_MAX_LENGTH = 20;

/**
 * One message for "no such code", "expired", "switched off", "not started yet" and "already used",
 * so the Apply box can't be used to probe which codes exist or what state they are in.
 */
export const DISCOUNT_INVALID_MESSAGE = "That code isn't valid or has already been used.";

/** Reusable codes only. Shown with a Sign in link. */
export const DISCOUNT_SIGN_IN_MESSAGE = "Sign in to use this code. Each account can use it once.";

const CODE_FORMAT = /^[A-Za-z0-9-]+$/;

/**
 * Trims and upper-cases what the customer typed. Null when it is empty, too long or has characters
 * a code can't contain. Codes are matched case-insensitively, so "spring10" finds SPRING10.
 */
export function normalizeDiscountCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim();
  if (code.length === 0 || code.length > DISCOUNT_CODE_MAX_LENGTH || !CODE_FORMAT.test(code)) return null;
  return code.toUpperCase();
}
