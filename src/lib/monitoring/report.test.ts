import { afterEach, describe, expect, it, vi } from "vitest";
import { redactPath, redactText } from "./redact";
import { buildErrorReport, reportError } from "./report";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("redactText", () => {
  it("masks emails but keeps the first letter and the domain", () => {
    expect(redactText("No customer for jane.doe+shop@example.com found")).toBe(
      "No customer for j***@example.com found",
    );
  });

  it("removes credentials from connection strings", () => {
    const out = redactText("connect failed: postgres://app_user:hunter2@db.example.com:5432/mm");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("app_user");
    expect(out).toContain("db.example.com");
  });

  it("removes bearer tokens and JWTs", () => {
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJlMTIz";
    expect(redactText(`Authorization: Bearer ${jwt}`)).not.toContain("eyJ");
    expect(redactText(`bad token ${jwt} rejected`)).toBe("bad token [REDACTED] rejected");
    expect(redactText("header Bearer abc.def-ghi_123")).toBe("header Bearer [REDACTED]");
  });

  it("removes provider keys", () => {
    for (const secret of [
      "sk_test_51Habcdefghijklmnop",
      "whsec_abcdefghijklmnop1234",
      "shippo_test_abcdef1234567890",
      "AKIAIOSFODNN7EXAMPLE",
    ]) {
      expect(redactText(`failed with ${secret} here`), secret).not.toContain(secret);
    }
  });

  it("removes cookie, password and token values by key name", () => {
    const out = redactText(
      'cookie: mm_id=abc123; mm_refresh=zzz999 | {"password":"s3cret!","token":"t0k3n"} | secret=shh',
    );
    for (const leaked of ["abc123", "zzz999", "s3cret!", "t0k3n", "shh"]) {
      expect(out, leaked).not.toContain(leaked);
    }
  });

  it("removes query-string values such as one-time codes", () => {
    const out = redactText("GET /auth/callback?code=ABC123&state=xyz failed");
    expect(out).toBe("GET /auth/callback?code=[REDACTED]&state=[REDACTED] failed");
  });

  it("removes the discount code Stripe names in an error", () => {
    const out = redactText("An active promotion code with `code: SUMMER10` already exists.");
    expect(out).not.toContain("SUMMER10");
    expect(out).toContain("already exists");
  });

  it("leaves ordinary text and Node error codes alone", () => {
    const text = "connect ECONNREFUSED 127.0.0.1:5432 (code: 'ECONNREFUSED')";
    expect(redactText(text)).toBe(text);
  });
});

describe("redactPath", () => {
  it("drops the query string and fragment", () => {
    expect(redactPath("/auth/reset?email=jane@example.com&code=123456#x")).toBe("/auth/reset");
    expect(redactPath("/products/blue-tee")).toBe("/products/blue-tee");
  });

  it("masks the guest order token (a UUID) in the path", () => {
    expect(redactPath("/orders/3f2b8c1e-9a4d-4b7e-8c21-5d6f7a8b9c0d")).toBe("/orders/[REDACTED]");
    expect(redactPath("/products/blue-pajamas")).toBe("/products/blue-pajamas");
  });
});

describe("redactText UUIDs", () => {
  it("masks UUIDs of either case and leaves other text alone", () => {
    const out = redactText("Order 3F2B8C1E-9A4D-4B7E-8C21-5D6F7A8B9C0D and 3f2b8c1e-9a4d-4b7e-8c21-5d6f7a8b9c0d failed for order 42");
    expect(out).toBe("Order [REDACTED] and [REDACTED] failed for order 42");
  });
});

describe("buildErrorReport", () => {
  it("has a stable shape with every key present", () => {
    const report = buildErrorReport(new Error("boom"));
    expect(Object.keys(report).sort()).toEqual(
      [
        "digest",
        "level",
        "message",
        "method",
        "name",
        "path",
        "routePath",
        "routeType",
        "stack",
        "time",
      ].sort(),
    );
    expect(report.level).toBe("error");
    expect(report.message).toBe("boom");
    expect(report.name).toBe("Error");
    expect(report.digest).toBeNull();
    expect(report.path).toBeNull();
    expect(report.method).toBeNull();
    expect(report.routeType).toBeNull();
    expect(report.stack).toContain("boom");
    expect(Number.isNaN(Date.parse(report.time))).toBe(false);
  });

  it("carries request context and the error digest", () => {
    const error = Object.assign(new Error("render failed"), { digest: "1234567890" });
    const report = buildErrorReport(error, {
      path: "/products/blue-tee?color=Blue",
      method: "GET",
      routeType: "render",
      routePath: "/products/[slug]",
    });
    expect(report).toMatchObject({
      digest: "1234567890",
      path: "/products/blue-tee",
      method: "GET",
      routeType: "render",
      routePath: "/products/[slug]",
    });
  });

  it("redacts the message and stack, and never includes full emails", () => {
    const error = new Error(
      "Stripe failed for jane@example.com using sk_test_51Habcdefghijklmnop at postgres://u:pw@h/db",
    );
    const report = buildErrorReport(error, { path: "/checkout?email=jane@example.com" });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("jane@example.com");
    expect(serialized).not.toContain("sk_test_51Habcdefghijklmnop");
    expect(serialized).not.toContain("u:pw");
    expect(report.message).toContain("j***@example.com");
  });

  it("puts the label in front of the redacted message", () => {
    const report = buildErrorReport(new Error("No such customer for jane@example.com"), {
      label: "Return 12: refund not saved",
    });
    expect(report.message).toBe("Return 12: refund not saved: No such customer for j***@example.com");
    expect(report.level).toBe("error");
  });

  it("handles thrown non-errors", () => {
    expect(buildErrorReport("plain string").message).toBe("plain string");
    expect(buildErrorReport({ digest: "abc" }).digest).toBe("abc");
    expect(buildErrorReport(undefined).stack).toBeNull();
  });

  it("caps very long stacks", () => {
    const error = new Error("x");
    error.stack = Array.from({ length: 200 }, (_, i) => `    at frame${i}`).join("\n");
    expect(buildErrorReport(error).stack?.split("\n").length).toBeLessThanOrEqual(25);
  });
});

describe("reportError", () => {
  it("writes exactly one parseable JSON line", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    reportError(new Error("boom for bob@example.com"), { path: "/cart", method: "POST", routeType: "action" });
    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).not.toContain("\n");
    // The production alert's metric filter (infra/alerts.ts) matches this exact phrase.
    expect(line).toContain('"level":"error"');
    const parsed = JSON.parse(line);
    expect(parsed).toMatchObject({
      level: "error",
      message: "boom for b***@example.com",
      path: "/cart",
      method: "POST",
      routeType: "action",
    });
  });

  it("does not log the guest order token from the path", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const token = "3f2b8c1e-9a4d-4b7e-8c21-5d6f7a8b9c0d";
    reportError(new Error("boom"), { path: `/orders/${token}`, routePath: "/orders/[token]" });
    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).not.toContain(token);
    expect(JSON.parse(line).path).toBe("/orders/[REDACTED]");
  });

  it("never throws, even if logging fails", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("stderr closed");
    });
    expect(() => reportError(new Error("boom"))).not.toThrow();
  });
});
