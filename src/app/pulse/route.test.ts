import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tunnelPost = vi.fn();
const consumeRateLimit = vi.fn();
const getClientIp = vi.fn();
vi.mock("@sentry/nextjs/tunnel", () => ({
  createSentryTunnelRoute: () => ({ POST: (request: Request) => tunnelPost(request) }),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({ marker: "db" }) }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: () => getClientIp() }));
vi.mock("@/lib/monitoring", () => ({ logSecurityEvent: vi.fn() }));

import { POST } from "./route";

const MAX_BODY_BYTES = 100_000;

/** No body, so the runtime adds no content-length of its own: the header is exactly what is passed. */
const call = (headers: Record<string, string> = {}) =>
  POST(new Request("https://shop.example/pulse", { method: "POST", headers }));

beforeEach(() => {
  vi.stubEnv("SENTRY_DSN", "https://abc123@o1.ingest.sentry.io/1");
  tunnelPost.mockReset().mockResolvedValue(new Response("ok", { status: 200 }));
  consumeRateLimit.mockReset().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  getClientIp.mockReset().mockResolvedValue("203.0.113.9");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /pulse", () => {
  it("is a 404 without a DSN", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const response = await call({ "content-length": "10" });
    expect(response.status).toBe(404);
    expect(tunnelPost).not.toHaveBeenCalled();
  });

  it("refuses a missing content-length with 411 before the limiter and the tunnel", async () => {
    const response = await call();
    expect(response.status).toBe(411);
    expect(await response.text()).toBe("");
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(tunnelPost).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-5", "1.5", "", "NaN", "Infinity"])("refuses content-length %j with 411", async (value) => {
    const response = await call({ "content-length": value });
    expect(response.status).toBe(411);
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(tunnelPost).not.toHaveBeenCalled();
  });

  it("refuses a body over the cap with 413", async () => {
    const response = await call({ "content-length": String(MAX_BODY_BYTES + 1) });
    expect(response.status).toBe(413);
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(tunnelPost).not.toHaveBeenCalled();
  });

  it("refuses a length too big for a safe integer with 413, not 411", async () => {
    const response = await call({ "content-length": "99999999999999999999" });
    expect(response.status).toBe(413);
    expect(tunnelPost).not.toHaveBeenCalled();
  });

  it("forwards a valid length, including exactly the cap", async () => {
    for (const length of ["1", String(MAX_BODY_BYTES)]) {
      tunnelPost.mockClear();
      const response = await call({ "content-length": length });
      expect(response.status).toBe(200);
      expect(tunnelPost).toHaveBeenCalledTimes(1);
    }
    expect(consumeRateLimit).toHaveBeenCalled();
  });
});
