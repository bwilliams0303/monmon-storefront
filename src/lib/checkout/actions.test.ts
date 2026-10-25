import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readCart = vi.fn();
const consumeRateLimit = vi.fn();
const startCheckout = vi.fn();
const abandonCheckoutSession = vi.fn();
const readPendingSessionId = vi.fn();
const getSession = vi.fn();

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: ["owner@example.com"] }) }));
vi.mock("@/lib/auth/customer", () => ({ upsertCustomer: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ getSession: () => getSession() }));
vi.mock("@/lib/cart/store", () => ({ readCart: () => readCart(), writeCart: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/env", () => ({
  env: () => ({ APP_STAGE: "development", PASSWORD_RESET_SECRET: "x".repeat(40) }),
}));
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
  getSession.mockResolvedValue(null);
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

  it("passes a hashed client key (never the raw IP) to startCheckout, exempting only admins", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    const guest = startCheckout.mock.calls[0][1].client;
    expect(guest.exempt).toBe(false);
    expect(guest.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(guest.keyHash).not.toContain("203.0.113.9");

    getSession.mockResolvedValue(admin);
    await checkoutAction();
    expect(startCheckout.mock.calls[1][1].client.exempt).toBe(true);
    expect(startCheckout.mock.calls[1][1].client.keyHash).toBe(guest.keyHash);
  });

  it("shows a friendly message, not a redirect, when the client holds too much stock", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "limit" });
    const state = await checkoutAction();
    expect(state.error).toMatch(/lot of items on hold/i);
  });

  it("does not spend an attempt on an empty cart", async () => {
    readCart.mockResolvedValue([]);
    await expect(checkoutAction()).rejects.toThrow("REDIRECT /cart");
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });
});

const admin = {
  sub: "1",
  email: "owner@example.com",
  emailVerified: true,
  name: null,
  groups: ["admin"],
  identityProvider: "Google",
};
const shopper = { ...admin, sub: "2", email: "shopper@example.com", groups: [] };

describe("checkoutAction while the store is closed", () => {
  function setEnv(vars: Record<string, string>) {
    for (const key of ["APP_STAGE", "STORE_CLOSED", "PAYMENTS_TEST_MODE"]) vi.stubEnv(key, undefined);
    for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value);
  }
  afterEach(() => vi.unstubAllEnvs());

  function expectNothingStarted() {
    expect(readCart).not.toHaveBeenCalled();
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(abandonCheckoutSession).not.toHaveBeenCalled();
    expect(startCheckout).not.toHaveBeenCalled();
  }

  const closedCases = [
    ["STORE_CLOSED in production", { APP_STAGE: "production", STORE_CLOSED: "true" }],
    ["production on sandbox keys", { APP_STAGE: "production", PAYMENTS_TEST_MODE: "true" }],
    ["STORE_CLOSED in development", { APP_STAGE: "development", STORE_CLOSED: "true" }],
  ] as const;

  it.each(closedCases)(
    "refuses a signed-out visitor (%s) before the cart, rate limit, hold or Stripe",
    async (_name, vars) => {
      setEnv(vars);
      const state = await checkoutAction();
      expect(state.error).toMatch(/checkout isn't open yet/i);
      expect(state.error).toMatch(/nothing was charged/i);
      expectNothingStarted();
    },
  );

  it("refuses a signed-in customer with the same friendly error (no redirect)", async () => {
    setEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    getSession.mockResolvedValue(shopper);
    const state = await checkoutAction();
    expect(state.error).toMatch(/checkout isn't open yet/i);
    expectNothingStarted();
  });

  it("refuses an admin-group user whose email is not on the allow-list", async () => {
    setEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    getSession.mockResolvedValue({ ...admin, email: "someone-else@example.com" });
    const state = await checkoutAction();
    expect(state.error).toMatch(/checkout isn't open yet/i);
    expectNothingStarted();
  });

  it.each(closedCases)("lets an admin through (%s) with the rate limit unchanged", async (_name, vars) => {
    setEnv(vars);
    getSession.mockResolvedValue(admin);
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(consumeRateLimit).toHaveBeenCalledWith(expect.anything(), "checkout:203.0.113.9", CHECKOUT_START_LIMIT);
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("still rate limits an admin", async () => {
    setEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    getSession.mockResolvedValue(admin);
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const state = await checkoutAction();
    expect(state.error).toMatch(/too many checkout attempts/i);
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("starts checkout for anyone once the store is open (production, live keys)", async () => {
    setEnv({ APP_STAGE: "production" });
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("is never closed on staging, even if the variables are set there", async () => {
    setEnv({ APP_STAGE: "staging", STORE_CLOSED: "true", PAYMENTS_TEST_MODE: "true" });
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("fails closed on an unknown stage", async () => {
    setEnv({ APP_STAGE: "prod" });
    const state = await checkoutAction();
    expect(state.error).toMatch(/checkout isn't open yet/i);
    expectNothingStarted();
  });
});
