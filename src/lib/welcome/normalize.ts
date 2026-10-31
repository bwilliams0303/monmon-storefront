import { createHmac } from "node:crypto";

// The welcome code is one per email address, ever. To stop "me+1@gmail.com", "m.e@gmail.com" and
// similar from counting as new people, the address is reduced to a canonical form first, and only
// an HMAC of that form is stored (table welcome_offer_claims), never the address.

const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

/**
 * Trim and lowercase; drop a "+tag" from the local part (every domain); for Gmail, remove dots and
 * treat googlemail.com as gmail.com. An address without exactly one "@" is only trimmed and lowercased.
 */
export function normalizeEmailForWelcome(email: string): string {
  const lower = email.trim().toLowerCase();
  const at = lower.lastIndexOf("@");
  if (at < 1 || lower.indexOf("@") !== at) return lower;
  let local = lower.slice(0, at);
  let domain = lower.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus >= 0) local = local.slice(0, plus);
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replaceAll(".", "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}

/** The stored value: an HMAC with its own purpose string, so it can't be matched against the rate-limit hashes. */
export function hashWelcomeEmail(email: string, secret: string): string {
  return createHmac("sha256", secret).update(`welcome-offer:${normalizeEmailForWelcome(email)}`).digest("hex");
}
