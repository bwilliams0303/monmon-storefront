import { createHash } from "node:crypto";
import { redactPath, redactText } from "./redact";

/** First 12 hex characters of sha256(lowercased, trimmed email): enough to correlate, useless as an address. */
export function emailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 12);
}

export type SecurityEvent = {
  /** Short snake_case name, e.g. "admin_denied". */
  event: string;
  /** Request path; any query string is dropped. */
  path?: string;
  /** A short machine reason such as "state_mismatch". Never an error message from a provider. */
  reason?: string;
  /** A signed-in person's email; only its hash is logged. */
  email?: string;
};

/**
 * One structured JSON warning line on stderr for a refused or failed security-relevant action.
 * Never pass tokens, codes or cookies: only the fields above exist, they are scrubbed with
 * the same redactor as error reports, and emails appear only as a hash. Never throws.
 */
export function logSecurityEvent({ event, path, reason, email }: SecurityEvent): void {
  try {
    console.warn(
      JSON.stringify({
        level: "warn",
        event,
        ...(path ? { path: redactPath(path) } : {}),
        ...(reason ? { reason: redactText(reason) } : {}),
        ...(email ? { emailHash: emailHash(email) } : {}),
      }),
    );
  } catch {
    // Logging must never break the request.
  }
}
