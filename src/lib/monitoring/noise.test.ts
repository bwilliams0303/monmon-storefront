import type { ErrorEvent } from "@sentry/core";
import { describe, expect, it } from "vitest";
import { clientSentryOptions, TUNNEL_PATH } from "./sentry-client";
import { BOT_USER_AGENT, DENY_URLS, dropClientEvent, isIgnoredMessage, isNextControlFlow } from "./noise";

const matchesIgnored = isIgnoredMessage;

describe("IGNORE_ERRORS", () => {
  it.each([
    "ResizeObserver loop completed with undelivered notifications.",
    "ResizeObserver loop limit exceeded",
    "Script error.",
    "TypeError: Failed to fetch",
    "TypeError: NetworkError when attempting to fetch resource.",
    "TypeError: Load failed",
    "AbortError: The user aborted a request.",
    "Non-Error promise rejection captured with value: Object Not Found Matching Id:3",
    "SyntaxError: Unexpected token '<'",
    "Java object is gone",
  ])("ignores %s", (message) => {
    expect(matchesIgnored(message)).toBe(true);
  });

  it.each([
    "TypeError: Cannot read properties of undefined (reading 'price')",
    "ChunkLoadError: Loading chunk 12 failed.",
    "Error: Hydration failed because the server rendered HTML didn't match the client",
    "Failed to fetch product list from the server returned 500",
  ])("keeps %s", (message) => {
    expect(matchesIgnored(message)).toBe(false);
  });
});

describe("DENY_URLS and BOT_USER_AGENT", () => {
  it("denies extension scripts and not our own", () => {
    const denied = (url: string) => DENY_URLS.some((rule) => rule.test(url));
    expect(denied("chrome-extension://abc/content.js")).toBe(true);
    expect(denied("moz-extension://abc/content.js")).toBe(true);
    expect(denied("safari-web-extension://abc/x.js")).toBe(true);
    expect(denied("https://wearmonmon.com/_next/static/chunks/a.js")).toBe(false);
  });

  it("recognises crawlers and headless browsers, not shoppers", () => {
    expect(BOT_USER_AGENT.test("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(BOT_USER_AGENT.test("Mozilla/5.0 HeadlessChrome/120.0 Safari/537.36")).toBe(true);
    expect(BOT_USER_AGENT.test("Lighthouse")).toBe(true);
    expect(BOT_USER_AGENT.test("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1")).toBe(false);
  });
});

describe("dropClientEvent", () => {
  const event = (value: string) => ({ exception: { values: [{ value }] } }) as unknown as ErrorEvent;

  it("drops bot traffic", () => {
    expect(dropClientEvent(event("x"), undefined, "Googlebot/2.1")).toBe(true);
  });

  it("drops redirect and notFound control flow, by digest or message", () => {
    expect(dropClientEvent(event("x"), { originalException: Object.assign(new Error("x"), { digest: "NEXT_REDIRECT;push;/a;307;" }) }, "Safari")).toBe(true);
    expect(dropClientEvent(event("NEXT_NOT_FOUND"), undefined, "Safari")).toBe(true);
    expect(isNextControlFlow("NEXT_HTTP_ERROR_FALLBACK;404")).toBe(true);
  });

  it("keeps real errors", () => {
    expect(dropClientEvent(event("Cannot read properties of undefined"), undefined, "Safari")).toBe(false);
    expect(isNextControlFlow("A real NEXT_REDIRECT mention", null, undefined)).toBe(false);
  });
});

describe("clientSentryOptions", () => {
  const options = clientSentryOptions({ dsn: "https://k@o1.ingest.sentry.io/2", stage: "production", release: "abc" });

  it("tunnels through the same-site route, sends no PII and no traces", () => {
    expect(options.tunnel).toBe(TUNNEL_PATH);
    expect(options.sendDefaultPii).toBe(false);
    expect(options.environment).toBe("production");
    expect(options.release).toBe("abc");
    expect("tracesSampleRate" in options).toBe(false);
    expect("replaysSessionSampleRate" in options).toBe(false);
  });

  it("filters, then scrubs", () => {
    const event = { message: "hi jane@example.com", request: { headers: { cookie: "a=b" } } } as unknown as ErrorEvent;
    const out = options.beforeSend(event);
    expect(out?.message).toBe("hi j***@example.com");
    expect(out?.request?.headers).toBeUndefined();
  });

  it("uses a short integration list: no sessions (they would post on every page view), tracing or breadcrumbs", () => {
    const names = options.integrations.map((integration) => integration.name);
    expect(names).toContain("GlobalHandlers");
    expect(names).not.toContain("BrowserSession");
    expect(names).not.toContain("BrowserTracing");
    expect(names).not.toContain("Replay");
  });
});
