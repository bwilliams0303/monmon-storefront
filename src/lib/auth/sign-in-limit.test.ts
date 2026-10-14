import { beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example.test" }));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));

import { SIGN_IN_IP_LIMIT } from "@/lib/rate-limit/limits";
import { signInRateLimitResponse, TOO_MANY_SIGN_INS } from "./sign-in-limit";

beforeEach(() => vi.clearAllMocks());

describe("signInRateLimitResponse", () => {
  it("counts the step per client IP and lets it through while allowed", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    expect(await signInRateLimitResponse()).toBeNull();
    expect(consumeRateLimit).toHaveBeenCalledWith(expect.anything(), "sign-in:203.0.113.9", SIGN_IN_IP_LIMIT);
  });

  it("redirects to the error page with a Retry-After when limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 420 });
    const response = await signInRateLimitResponse();
    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toBe(
      `https://shop.example.test/auth/error?reason=${TOO_MANY_SIGN_INS}`,
    );
    expect(response?.headers.get("retry-after")).toBe("420");
    expect(response?.headers.get("cache-control")).toBe("no-store");
  });
});
