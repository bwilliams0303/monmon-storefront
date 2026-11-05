import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  consumeRateLimit: vi.fn(),
  subscribeToList: vi.fn(),
  reportError: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: mocks.consumeRateLimit,
}));
vi.mock("@/lib/newsletter/klaviyo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/newsletter/klaviyo")>()),
  subscribeToList: mocks.subscribeToList,
}));
vi.mock("@/lib/monitoring", () => ({ reportError: mocks.reportError }));

import { KlaviyoError } from "@/lib/newsletter/klaviyo";
import { POST } from "./route";

const ORIGIN = "https://shop.example.com";

function post(
  fields: Record<string, string> | null,
  headers: Record<string, string> = { origin: ORIGIN },
) {
  const body = fields === null ? undefined : new URLSearchParams(fields);
  return new NextRequest(`${ORIGIN}/api/join`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body,
  });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", ORIGIN);
  vi.stubEnv("PRELAUNCH", "true");
  mocks.consumeRateLimit.mockResolvedValue({ allowed: true });
  mocks.subscribeToList.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("POST /api/join", () => {
  it("is a 404 unless PRELAUNCH is true", async () => {
    vi.stubEnv("PRELAUNCH", "");
    const response = await POST(post({ email: "jane@example.com" }));
    expect(response.status).toBe(404);
    expect(mocks.subscribeToList).not.toHaveBeenCalled();
  });

  it("joins a valid address, trimmed and lower-cased, and answers JSON with no-store", async () => {
    const response = await POST(post({ email: "  Jane@Example.COM " }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "joined" });
    expect(mocks.subscribeToList).toHaveBeenCalledWith("jane@example.com");
  });

  it("also accepts a multipart form, which is what the page sends", async () => {
    const form = new FormData();
    form.set("email", "jane@example.com");
    const request = new NextRequest(`${ORIGIN}/api/join`, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: form,
    });
    expect((await POST(request)).status).toBe(200);
  });

  it("answers a repeat address with the same success", async () => {
    const first = await (await POST(post({ email: "jane@example.com" }))).json();
    const second = await (await POST(post({ email: "jane@example.com" }))).json();
    expect(second).toEqual(first);
  });

  it("refuses other origins, and a missing Origin unless the browser says same-origin", async () => {
    expect((await POST(post({ email: "a@b.co" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(post({ email: "a@b.co" }, {}))).status).toBe(403);
    expect((await POST(post({ email: "a@b.co" }, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect((await POST(post({ email: "a@b.co" }, { "sec-fetch-site": "same-origin" }))).status).toBe(200);
    expect(mocks.subscribeToList).toHaveBeenCalledTimes(1);
  });

  it("rejects bodies that are not a form", async () => {
    const json = new NextRequest(`${ORIGIN}/api/join`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ email: "jane@example.com" }),
    });
    expect((await POST(json)).status).toBe(415);
    const none = new NextRequest(`${ORIGIN}/api/join`, { method: "POST", headers: { origin: ORIGIN } });
    expect((await POST(none)).status).toBe(415);
    expect(mocks.subscribeToList).not.toHaveBeenCalled();
  });

  it("rejects a large body", async () => {
    const response = await POST(post({ email: "jane@example.com", pad: "x".repeat(5000) }, {
      origin: ORIGIN,
      "content-length": "5100",
    }));
    expect(response.status).toBe(413);
    expect(mocks.subscribeToList).not.toHaveBeenCalled();
  });

  it("pretends success for a filled honeypot and sends nothing", async () => {
    const response = await POST(post({ email: "bot@example.com", company: "Acme" }));
    expect(await response.json()).toEqual({ status: "joined" });
    expect(mocks.subscribeToList).not.toHaveBeenCalled();
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
  });

  it("rejects an invalid or missing address with the message, before spending a rate-limit attempt", async () => {
    for (const fields of <Record<string, string>[]>[
      { email: "not-an-email" },
      { email: "" },
      { email: "   " },
      { email: `${"a".repeat(250)}@example.com` },
      {},
    ]) {
      const response = await POST(post(fields));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        status: "error",
        message: "Enter an email address like name@example.com.",
      });
    }
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
    expect(mocks.subscribeToList).not.toHaveBeenCalled();
  });

  it("limits to 5 tries per 10 minutes per IP, and says how long to wait", async () => {
    await POST(post({ email: "jane@example.com" }));
    const [, key, rule] = mocks.consumeRateLimit.mock.calls[0];
    expect(key).toBe("join:203.0.113.9");
    expect(rule).toEqual({ limit: 5, windowSeconds: 600 });

    mocks.consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 420 });
    const response = await POST(post({ email: "jane@example.com" }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("420");
    expect(await response.json()).toEqual({
      status: "error",
      message: "Too many tries. Wait 7 minutes and try again.",
    });
    expect(mocks.subscribeToList).toHaveBeenCalledTimes(1);
  });

  it("reports a Klaviyo failure without the address and shows only the generic message", async () => {
    mocks.subscribeToList.mockRejectedValue(new KlaviyoError(500));
    const response = await POST(post({ email: "jane@example.com" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "error",
      message: "We couldn't sign you up just now. Please try again in a minute.",
    });
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.reportError.mock.calls)).not.toContain("jane@example.com");
    expect(JSON.stringify(mocks.reportError.mock.calls)).not.toContain("example.com");
  });

  it("still takes the sign-up if the rate limiter itself fails, and reports it", async () => {
    mocks.consumeRateLimit.mockRejectedValue(new Error("database is down"));
    const response = await POST(post({ email: "jane@example.com" }));
    expect(await response.json()).toEqual({ status: "joined" });
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(mocks.subscribeToList).toHaveBeenCalledTimes(1);
  });
});
