import { describe, expect, it } from "vitest";
import { configureBrowserSentry, isReportable, reportBrowserError } from "./browser-report";

describe("isReportable", () => {
  it("accepts a real error from our own script", () => {
    expect(isReportable(new TypeError("Cannot read properties of undefined"), "https://wearmonmon.com/_next/static/a.js")).toBe(true);
  });

  it("rejects non-errors (their messages are noise)", () => {
    expect(isReportable("some string")).toBe(false);
    expect(isReportable(undefined)).toBe(false);
    expect(isReportable({ message: "x" })).toBe(false);
  });

  it("rejects extension scripts and known browser noise before anything is downloaded", () => {
    expect(isReportable(new Error("boom"), "chrome-extension://abc/content.js")).toBe(false);
    expect(isReportable(new Error("ResizeObserver loop completed with undelivered notifications."))).toBe(false);
    expect(isReportable(new TypeError("Failed to fetch"))).toBe(false);
    expect(isReportable(new SyntaxError("Unexpected token '<'"))).toBe(false);
  });
});

describe("outside a browser or before configuration", () => {
  it("does nothing and never throws", () => {
    expect(() => reportBrowserError(new Error("boom"))).not.toThrow();
    expect(() => configureBrowserSentry({ dsn: "https://k@o1.ingest.sentry.io/2", stage: "production", release: "abc" })).not.toThrow();
  });
});
