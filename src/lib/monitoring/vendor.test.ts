import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => {
  const scope = { setTags: vi.fn() };
  return {
    scope,
    getClient: vi.fn(),
    captureException: vi.fn(),
    flush: vi.fn(async () => true),
    withScope: vi.fn((callback: (scope: unknown) => void) => callback(scope)),
  };
});
vi.mock("@sentry/core", () => sdk);

import { buildErrorReport, reportError } from "./report";
import { flushVendor, forwardToVendor } from "./vendor";

const REQUEST_CONTEXT = Symbol.for("@next/request-context");

beforeEach(() => {
  sdk.getClient.mockReturnValue({ getDsn: () => ({ host: "o1.ingest.sentry.io" }) });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  delete (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT];
});

describe("forwardToVendor", () => {
  it("does nothing without a client or without a DSN", () => {
    const report = buildErrorReport(new Error("boom"));
    sdk.getClient.mockReturnValue(undefined);
    forwardToVendor(report);
    sdk.getClient.mockReturnValue({ getDsn: () => undefined });
    forwardToVendor(report);
    expect(sdk.captureException).not.toHaveBeenCalled();
    expect(sdk.flush).not.toHaveBeenCalled();
  });

  it("captures an Error rebuilt from the redacted report, never the original", () => {
    const original = new Error("No customer for jane@example.com with sk_test_51Habcdefghijkl");
    original.name = "StripeError";
    const report = buildErrorReport(original, {
      path: "/account/orders/5?token=abc",
      method: "POST",
      routeType: "action",
      routePath: "/account/orders/[id]",
      digest: "d1g3st",
    });

    forwardToVendor(report);

    expect(sdk.captureException).toHaveBeenCalledTimes(1);
    const sent = sdk.captureException.mock.calls[0]?.[0] as Error;
    expect(sent).not.toBe(original);
    expect(sent.name).toBe("StripeError");
    expect(sent.message).toBe(report.message);
    expect(sent.message).not.toContain("jane@");
    expect(sent.message).not.toContain("sk_test_51H");
    expect(sent.stack).toBe(report.stack);
    expect(sdk.scope.setTags).toHaveBeenCalledWith({
      path: "/account/orders/5",
      method: "POST",
      routeType: "action",
      routePath: "/account/orders/[id]",
      digest: "d1g3st",
    });
  });

  it("keeps redirect and notFound control flow out of Sentry", () => {
    forwardToVendor(buildErrorReport(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/x" })));
    forwardToVendor(buildErrorReport(new Error("x"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }));
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it("never throws, even if the SDK does", () => {
    sdk.captureException.mockImplementationOnce(() => {
      throw new Error("sdk down");
    });
    expect(() => forwardToVendor(buildErrorReport(new Error("boom")))).not.toThrow();
    sdk.getClient.mockImplementationOnce(() => {
      throw new Error("sdk down");
    });
    expect(() => forwardToVendor(buildErrorReport(new Error("boom")))).not.toThrow();
  });

  it("asks the platform to keep the invocation alive until the send finishes", () => {
    const waitUntil = vi.fn();
    (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT] = { get: () => ({ waitUntil }) };
    forwardToVendor(buildErrorReport(new Error("boom")));
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(waitUntil.mock.calls[0]?.[0]).toBeInstanceOf(Promise);
    expect(sdk.flush).toHaveBeenCalledWith(2000);
  });

  it("works outside a request (no waitUntil)", () => {
    expect(() => forwardToVendor(buildErrorReport(new Error("boom")))).not.toThrow();
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
  });

  it("is what reportError calls", () => {
    reportError(new Error("boom"), { path: "/x?y=1" });
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
  });
});

describe("flushVendor", () => {
  it("flushes and swallows failures", async () => {
    await flushVendor();
    expect(sdk.flush).toHaveBeenCalledWith(2000);
    sdk.flush.mockRejectedValueOnce(new Error("timeout"));
    await expect(flushVendor(10)).resolves.toBeUndefined();
  });
});
