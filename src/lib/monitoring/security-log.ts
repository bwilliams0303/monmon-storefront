import { createHash } from "node:crypto";
import { redactPath, redactText } from "./redact";

/** First 12 hex characters of sha256(lowercased, trimmed email): enough to correlate, useless as an address. */
export function emailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 12);
}

/** A request to the Stripe webhook that failed verification (answered 400). `reason` is a StripeWebhookRejection. */
export const STRIPE_WEBHOOK_REJECTED = "stripe_webhook_rejected";

export type StripeWebhookRejection =
  | "missing_signature"
  | "stale_timestamp"
  | "wrong_mode"
  | "bad_signature"
  | "bad_payload";

/**
 * Sorts the error from `verifyStripeEvent` (src/lib/orders/events.ts) into a fixed category, so the
 * log never carries the error's own text (Stripe's messages can quote parts of the request).
 * Anything unrecognised is "bad_payload"; a signature that does not match is "bad_signature".
 */
export function stripeWebhookRejection(error: unknown): StripeWebhookRejection {
  const message = error instanceof Error ? error.message : "";
  if (/^Missing Stripe-Signature header/.test(message)) return "missing_signature";
  if (/tolerance zone/i.test(message)) return "stale_timestamp";
  if (/^(Live|Test) mode event /.test(message)) return "wrong_mode";
  if (/signature|signatures|webhook payload/i.test(message)) return "bad_signature";
  return "bad_payload";
}

export type SecurityEvent = {
  /** Short snake_case name, e.g. "admin_denied" or STRIPE_WEBHOOK_REJECTED. */
  event: string;
  /** Request path; any query string is dropped. */
  path?: string;
  /** A short machine reason such as "state_mismatch". Never an error message from a provider. */
  reason?: string;
  /** A signed-in person's email; only its hash is logged. */
  email?: string;
  /** A hex hash that stands for the client (e.g. the rate limiter's HMAC of the IP); only its first 12 characters are logged. */
  clientHash?: string;
};

/**
 * One structured JSON warning line on stderr for a refused or failed security-relevant action.
 * Never pass tokens, codes or cookies: only the fields above exist, they are scrubbed with
 * the same redactor as error reports, and emails and clients appear only as short hashes. Never throws.
 */
export function logSecurityEvent({ event, path, reason, email, clientHash }: SecurityEvent): void {
  try {
    console.warn(
      JSON.stringify({
        level: "warn",
        event,
        ...(path ? { path: redactPath(path) } : {}),
        ...(reason ? { reason: redactText(reason) } : {}),
        ...(email ? { emailHash: emailHash(email) } : {}),
        ...(clientHash ? { clientHash: clientHash.slice(0, 12) } : {}),
      }),
    );
  } catch {
    // Logging must never break the request.
  }
}
