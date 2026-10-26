import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emailHash, logSecurityEvent } from "./security-log";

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
