import { afterEach, describe, expect, it, vi } from "vitest";
import { buildErrorReport } from "../src/lib/monitoring/report";
import { logSecurityEvent } from "../src/lib/monitoring/security-log";
import { securityEventPattern } from "./alert-patterns";

afterEach(() => vi.restoreAllMocks());

// CloudWatch reads a quoted term as the literal phrase between the quotes, with `\"` meaning a quote.
const phrase = securityEventPattern.slice(1, -1).replaceAll('\\"', '"');
const matches = (line: string) => line.includes(phrase);
const lambdaLine = (message: string) => `2026-10-25T12:00:00.000Z\t4a1f9c2e-0000-4000-8000-000000000000\tWARN\t${message}`;

describe("securityEventPattern", () => {
  it("is one quoted term with escaped inner quotes", () => {
    expect(securityEventPattern.startsWith('"')).toBe(true);
    expect(securityEventPattern.endsWith('"')).toBe(true);
    expect(phrase).toBe('"level":"warn","event":"');
  });

  it("matches every line logSecurityEvent writes, with or without Lambda's text prefix", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    logSecurityEvent({ event: "rate_limited", reason: "checkout", clientHash: "abcdef0123456789" });
    logSecurityEvent({ event: "admin_denied", path: "/admin", email: "someone@example.com" });
    logSecurityEvent({ event: "sign_in_failed", reason: "state_mismatch" });
    expect(warn).toHaveBeenCalledTimes(3);
    for (const [line] of warn.mock.calls) {
      expect(matches(String(line))).toBe(true);
      expect(matches(lambdaLine(String(line)))).toBe(true);
    }
  });

  it("does not match application error reports or ordinary lines", () => {
    const report = JSON.stringify(buildErrorReport(new Error("boom"), { label: "x" }));
    expect(matches(lambdaLine(report))).toBe(false);
    expect(matches(lambdaLine('{"level":"warn","message":"slow query"}'))).toBe(false);
    expect(matches(lambdaLine("START RequestId: 1 Version: $LATEST"))).toBe(false);
  });
});
