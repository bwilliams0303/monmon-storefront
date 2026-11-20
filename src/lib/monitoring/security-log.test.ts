import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emailHash, logSecurityEvent, STRIPE_WEBHOOK_REJECTED, stripeWebhookRejection } from "./security-log";

afterEach(() => vi.restoreAllMocks());

function logged() {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  return {
    lines: () => warn.mock.calls.map(([line]) => String(line)),
    last: () => JSON.parse(String(warn.mock.calls.at(-1)?.[0])) as Record<string, unknown>,
  };
}

describe("emailHash", () => {
  it("is the first 12 hex of sha256 of the trimmed, lowercased email", () => {
    const expected = createHash("sha256").update("owner@example.com").digest("hex").slice(0, 12);
    expect(emailHash("  Owner@Example.com ")).toBe(expected);
    expect(emailHash("owner@example.com")).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("stripeWebhookRejection", () => {
  it("sorts the errors verifyStripeEvent throws into fixed categories", () => {
    const cases: Array<[string, string]> = [
      ["Missing Stripe-Signature header", "missing_signature"],
      ["Timestamp outside the tolerance zone", "stale_timestamp"],
      ["Live mode event evt_123 sent to the staging stage", "wrong_mode"],
      ["Test mode event evt_123 sent to the production stage", "wrong_mode"],
      ["No signatures found matching the expected signature for payload. Are you passing the raw request body", "bad_signature"],
      ["Unable to extract timestamp and signatures from header", "bad_signature"],
      ["No signatures found with expected scheme", "bad_signature"],
      ["No webhook payload was provided.", "bad_signature"],
      ["Unexpected token < in JSON at position 0", "bad_payload"],
    ];
    for (const [message, expected] of cases) {
      expect(stripeWebhookRejection(new Error(message)), message).toBe(expected);
    }
  });

  it("copes with a thrown value that is not an Error", () => {
    expect(stripeWebhookRejection("boom")).toBe("bad_payload");
    expect(stripeWebhookRejection(undefined)).toBe("bad_payload");
  });

  it("logs as the new event type with only the fixed reason", () => {
    const out = logged();
    logSecurityEvent({ event: STRIPE_WEBHOOK_REJECTED, path: "/api/webhooks/stripe", reason: "bad_signature" });
    expect(out.last()).toEqual({
      level: "warn",
      event: "stripe_webhook_rejected",
      path: "/api/webhooks/stripe",
      reason: "bad_signature",
    });
  });
});

describe("logSecurityEvent", () => {
  it("writes one JSON line with the hash instead of the email", () => {
    const out = logged();
    logSecurityEvent({ event: "admin_denied", path: "/admin/orders?token=abc", email: "Stranger@example.com" });
    expect(out.lines()).toHaveLength(1);
    expect(out.lines()[0]).not.toMatch(/stranger|example\.com/i);
    expect(out.last()).toEqual({
      level: "warn",
      event: "admin_denied",
      path: "/admin/orders",
      emailHash: emailHash("stranger@example.com"),
    });
  });

  it("includes only the fields it was given", () => {
    const out = logged();
    logSecurityEvent({ event: "sign_in_failed", reason: "state_mismatch" });
    expect(out.last()).toEqual({ level: "warn", event: "sign_in_failed", reason: "state_mismatch" });
  });

  it("logs only the first 12 characters of a client hash", () => {
    const out = logged();
    logSecurityEvent({ event: "rate_limited", reason: "checkout", clientHash: "0123456789abcdef".repeat(4) });
    expect(out.last()).toEqual({ level: "warn", event: "rate_limited", reason: "checkout", clientHash: "0123456789ab" });
  });

  it("scrubs secrets that slip into a reason", () => {
    const out = logged();
    logSecurityEvent({ event: "sign_in_failed", reason: "bad code=123456 for jane@example.com" });
    expect(out.lines()[0]).not.toContain("jane@example.com");
  });
});
