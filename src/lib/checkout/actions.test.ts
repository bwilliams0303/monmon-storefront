import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readCart = vi.fn();
const consumeRateLimit = vi.fn();
const startCheckout = vi.fn();
const abandonCheckoutSession = vi.fn();
const isKnownCheckoutSession = vi.fn();
const readPendingSessionId = vi.fn();
const getSession = vi.fn();
const mayLookUpCheckoutSession = vi.fn();
const retrieveSession = vi.fn();
const writeCart = vi.fn();
const readDiscountCode = vi.fn();
const clearDiscountCode = vi.fn();
const clearPendingSessionId = vi.fn();

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: ["owner@example.com"] }) }));
vi.mock("@/lib/auth/request-customer", () => ({ upsertRequestCustomer: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({ getSession: () => getSession() }));
vi.mock("@/lib/cart/store", () => ({
  readCart: () => readCart(),
  writeCart: (...args: unknown[]) => writeCart(...args),
  readDiscountCode: () => readDiscountCode(),
  clearDiscountCode: () => clearDiscountCode(),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/env", () => ({
  env: () => ({ APP_STAGE: "development", PASSWORD_RESET_SECRET: "x".repeat(40) }),
}));
vi.mock("@/lib/site", () => ({ siteUrl: () => "https://shop.example.com" }));
vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { retrieve: (...args: unknown[]) => retrieveSession(...args) } } }),
}));
vi.mock("./known-session", () => ({
  isKnownCheckoutSession: (...args: unknown[]) => isKnownCheckoutSession(...args),
  mayLookUpCheckoutSession: (...args: unknown[]) => mayLookUpCheckoutSession(...args),
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));
vi.mock("./pending", () => ({
  clearPendingSessionId: () => clearPendingSessionId(),
  parseSessionId: (value: unknown) => (typeof value === "string" && value.startsWith("cs_test_") ? value : null),
  readPendingSessionId: () => readPendingSessionId(),
  writePendingSessionId: vi.fn(),
}));
vi.mock("./start", () => ({
  startCheckout: (...args: unknown[]) => startCheckout(...args),
  abandonCheckoutSession: (...args: unknown[]) => abandonCheckoutSession(...args),
}));

import { CHECKOUT_START_LIMIT } from "@/lib/rate-limit/limits";
import { checkoutAction, finishCheckoutAction } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  readCart.mockResolvedValue([{ variantId: 1, quantity: 1 }]);
  readPendingSessionId.mockResolvedValue("cs_test_previous");
  getSession.mockResolvedValue(null);
  readDiscountCode.mockResolvedValue(undefined);
  isKnownCheckoutSession.mockResolvedValue(true);
});

describe("checkoutAction and the pending-session cookie", () => {
  beforeEach(() => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
  });

  it("abandons the previous session when it is one this store issued", async () => {
    await checkoutAction();
    expect(isKnownCheckoutSession).toHaveBeenCalledWith(expect.anything(), "cs_test_previous");
    expect(abandonCheckoutSession).toHaveBeenCalledTimes(1);
    expect(abandonCheckoutSession.mock.calls[0][0]).toBe("cs_test_previous");
  });

  it("never sends an id the store did not issue to Stripe, but still starts checkout", async () => {
    isKnownCheckoutSession.mockResolvedValue(false);
    await checkoutAction();
    expect(abandonCheckoutSession).not.toHaveBeenCalled();
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });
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
    expect(state.message).toMatch(/too many checkout attempts/i);
    expect(state.message).toMatch(/7 minutes/);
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
    expect(state.message).toMatch(/lot of items on hold/i);
  });

  it("logs checkout_hold_limited with a client hash only, once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "limit" });
    await checkoutAction();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toContain("203.0.113.9");
    expect(JSON.parse(line)).toEqual({
      level: "warn",
      event: "checkout_hold_limited",
      clientHash: expect.stringMatching(/^[0-9a-f]{12}$/),
    });
    warn.mockRestore();
  });

  it("logs nothing for the other checkout failures", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("does not spend an attempt on an empty cart", async () => {
    readCart.mockResolvedValue([]);
    await expect(checkoutAction()).rejects.toThrow("REDIRECT /cart");
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });
});

describe("checkoutAction with a discount code in the cart", () => {
  it("hands the code from the cart cookie to startCheckout", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    readDiscountCode.mockResolvedValue("SPRING10");
    await checkoutAction();
    expect(startCheckout.mock.calls[0][1].discountCode).toBe("SPRING10");
    expect(clearDiscountCode).not.toHaveBeenCalled();
  });

  it("passes no code when the cart has none", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    startCheckout.mockResolvedValue({ ok: false, reason: "payment" });
    await checkoutAction();
    expect(startCheckout.mock.calls[0][1].discountCode).toBeUndefined();
  });

  it("removes a code that is no longer valid and says so, instead of charging full price quietly", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    readDiscountCode.mockResolvedValue("SPRING10");
    startCheckout.mockResolvedValue({
      ok: false,
      reason: "discount",
      message: "That code isn't valid or has already been used.",
    });
    const state = await checkoutAction(); // no redirect to Stripe
    expect(clearDiscountCode).toHaveBeenCalledTimes(1);
    expect(state.message).toMatch(/isn't valid or has already been used/);
    expect(state.message).toMatch(/took it off your cart/i);
    expect(state.message).toMatch(/nothing was charged/i);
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
      expect(state.message).toMatch(/checkout isn't open yet/i);
      expect(state.message).toMatch(/nothing was charged/i);
      expectNothingStarted();
    },
  );

  it("refuses a signed-in customer with the same friendly error (no redirect)", async () => {
    setEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    getSession.mockResolvedValue(shopper);
    const state = await checkoutAction();
    expect(state.message).toMatch(/checkout isn't open yet/i);
    expectNothingStarted();
  });

  it("refuses an admin-group user whose email is not on the allow-list", async () => {
    setEnv({ APP_STAGE: "production", STORE_CLOSED: "true" });
    getSession.mockResolvedValue({ ...admin, email: "someone-else@example.com" });
    const state = await checkoutAction();
    expect(state.message).toMatch(/checkout isn't open yet/i);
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
    expect(state.message).toMatch(/too many checkout attempts/i);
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
    expect(state.message).toMatch(/checkout isn't open yet/i);
    expectNothingStarted();
  });
});

describe("finishCheckoutAction", () => {
  const id = "cs_test_mine1234567";

  beforeEach(() => {
    readPendingSessionId.mockResolvedValue(id);
    mayLookUpCheckoutSession.mockResolvedValue(true);
    retrieveSession.mockResolvedValue({ status: "complete" });
  });

  it("clears the cart and the cookie for this browser's completed session", async () => {
    await finishCheckoutAction(id);
    expect(retrieveSession).toHaveBeenCalledWith(id);
    expect(writeCart).toHaveBeenCalledWith([]);
    expect(clearDiscountCode).toHaveBeenCalledTimes(1); // the code was spent with the order
    expect(clearPendingSessionId).toHaveBeenCalledTimes(1);
  });

  it("never contacts Stripe when the id is not this browser's pending session", async () => {
    await finishCheckoutAction("cs_test_someoneelse1");
    await finishCheckoutAction("not-a-session-id");
    expect(mayLookUpCheckoutSession).not.toHaveBeenCalled();
    expect(retrieveSession).not.toHaveBeenCalled();
    expect(writeCart).not.toHaveBeenCalled();
  });

  it("never contacts Stripe for an id we did not issue or when the lookup limit is hit", async () => {
    mayLookUpCheckoutSession.mockResolvedValue(false);
    await finishCheckoutAction(id);
    expect(mayLookUpCheckoutSession).toHaveBeenCalledWith(id);
    expect(retrieveSession).not.toHaveBeenCalled();
    expect(writeCart).not.toHaveBeenCalled();
    expect(clearDiscountCode).not.toHaveBeenCalled();
    expect(clearPendingSessionId).not.toHaveBeenCalled();
  });

  it("leaves the cart alone while the session is not complete", async () => {
    retrieveSession.mockResolvedValue({ status: "open" });
    await finishCheckoutAction(id);
    expect(writeCart).not.toHaveBeenCalled();
  });
});
