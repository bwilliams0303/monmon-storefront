import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readCart = vi.fn();
const consumeRateLimit = vi.fn();
const startCheckout = vi.fn();
const abandonCheckoutSession = vi.fn();
const readPendingSessionId = vi.fn();

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: [] }) }));
vi.mock("@/lib/auth/customer", () => ({ upsertCustomer: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ getSession: async () => null }));
vi.mock("@/lib/cart/store", () => ({ readCart: () => readCart(), writeCart: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_STAGE: "development" }) }));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example.com" }));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({}) }));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));
vi.mock("./pending", () => ({
  clearPendingSessionId: vi.fn(),
  parseSessionId: vi.fn(),
  readPendingSessionId: () => readPendingSessionId(),
  writePendingSessionId: vi.fn(),
}));
vi.mock("./start", () => ({
  startCheckout: (...args: unknown[]) => startCheckout(...args),
  abandonCheckoutSession: (...args: unknown[]) => abandonCheckoutSession(...args),
}));

import { CHECKOUT_START_LIMIT } from "@/lib/rate-limit/limits";
import { checkoutAction } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  readCart.mockResolvedValue([{ variantId: 1, quantity: 1 }]);
  readPendingSessionId.mockResolvedValue("cs_test_previous");
});

describe("checkoutAction rate limit", () => {
  it("checks the limit per client IP", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      "checkout:203.0.113.9",
      CHECKOUT_START_LIMIT,
    );
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("returns a friendly message and creates no holds when limited", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 400 });
    const state = await checkoutAction();
    expect(state.error).toMatch(/too many checkout attempts/i);
    expect(state.error).toMatch(/7 minutes/);
    expect(startCheckout).not.toHaveBeenCalled();
    expect(abandonCheckoutSession).not.toHaveBeenCalled();
  });

  it("does not spend an attempt on an empty cart", async () => {
    readCart.mockResolvedValue([]);
    await expect(checkoutAction()).rejects.toThrow("REDIRECT /cart");
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });
});

describe("checkoutAction in browse-only mode (production on test keys)", () => {
  const saved = { stage: process.env.APP_STAGE, mode: process.env.PAYMENTS_TEST_MODE };
  afterEach(() => {
    for (const [key, value] of [
      ["APP_STAGE", saved.stage],
      ["PAYMENTS_TEST_MODE", saved.mode],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("refuses before the rate limit, any hold or any Stripe session", async () => {
    process.env.APP_STAGE = "production";
    process.env.PAYMENTS_TEST_MODE = "true";
    const state = await checkoutAction();
    expect(state.error).toMatch(/checkout isn't open yet/i);
    expect(state.error).toMatch(/nothing was charged/i);
    expect(readCart).not.toHaveBeenCalled();
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(abandonCheckoutSession).not.toHaveBeenCalled();
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("still starts checkout in production once the flag is off (live mode)", async () => {
    process.env.APP_STAGE = "production";
    delete process.env.PAYMENTS_TEST_MODE;
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("is never closed on staging, even if the flag is set there", async () => {
    process.env.APP_STAGE = "staging";
    process.env.PAYMENTS_TEST_MODE = "true";
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });
});
