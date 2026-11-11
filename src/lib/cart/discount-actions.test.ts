import { beforeEach, describe, expect, it, vi } from "vitest";

const validateDiscountCode = vi.fn();
const currentCustomerId = vi.fn();
const consumeRateLimit = vi.fn();
const writeDiscountCode = vi.fn();
const clearDiscountCode = vi.fn();
const refresh = vi.fn();
const getCartDetail = vi.fn();

vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({ marker: "db" }) }));
vi.mock("@/lib/discounts/validate", () => ({
  validateDiscountCode: (...args: unknown[]) => validateDiscountCode(...args),
}));
vi.mock("@/lib/discounts/viewer", () => ({ currentCustomerId: () => currentCustomerId() }));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));
vi.mock("./queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./queries")>()),
  getCartDetail: (...args: unknown[]) => getCartDetail(...args),
}));
vi.mock("./store", () => ({
  readCart: async () => [{ variantId: 1, quantity: 1 }],
  writeDiscountCode: (...args: unknown[]) => writeDiscountCode(...args),
  clearDiscountCode: () => clearDiscountCode(),
}));

import { DISCOUNT_INVALID_MESSAGE, DISCOUNT_SIGN_IN_MESSAGE } from "@/lib/discounts/code";
import { DISCOUNT_SALE_MESSAGE } from "@/lib/discounts/sale";
import { DISCOUNT_APPLY_CUSTOMER_LIMIT, DISCOUNT_APPLY_IP_LIMIT } from "@/lib/rate-limit/limits";
import { IDLE } from "@/lib/forms/action-state";
import { applyDiscountAction, removeDiscountAction } from "./discount-actions";

const form = (code: unknown) => {
  const data = new FormData();
  if (code !== undefined) data.set("code", code as string);
  return data;
};
const apply = (code: unknown) => applyDiscountAction(IDLE, form(code));

const good = {
  ok: true,
  discount: { id: 5, code: "SPRING10", kind: "promo", stripePromotionCodeId: "promo_1", percentOff: 10, amountOffCents: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  consumeRateLimit.mockResolvedValue({ allowed: true });
  currentCustomerId.mockResolvedValue(null);
  validateDiscountCode.mockResolvedValue(good);
  getCartDetail.mockResolvedValue({
    lines: [
      { status: "ok", lineTotalCents: 9180, compareAtCents: 10800 },
      { status: "ok", lineTotalCents: 2800, compareAtCents: null },
    ],
  });
});

describe("applyDiscountAction", () => {
  it("stores the canonical code and refreshes the cart on success", async () => {
    currentCustomerId.mockResolvedValue(42);
    expect(await apply(" spring10 ")).toEqual({ status: "success", message: "" });
    // The cart's lines go along, so an all-sale cart can be refused.
    expect(validateDiscountCode).toHaveBeenCalledWith({ marker: "db" }, "spring10", {
      customerId: 42,
      lines: [
        { totalCents: 9180, onSale: true },
        { totalCents: 2800, onSale: false },
      ],
    });
    expect(writeDiscountCode).toHaveBeenCalledWith("SPRING10");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, "", "   "])("asks for a code when given %j, without spending an attempt", async (value) => {
    const state = await apply(value);
    expect(state.message).toBe("Enter a code.");
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(validateDiscountCode).not.toHaveBeenCalled();
  });

  it("answers any refused code with the one generic message and stores nothing", async () => {
    validateDiscountCode.mockResolvedValue({ ok: false, reason: "invalid", message: DISCOUNT_INVALID_MESSAGE });
    const state = await apply("nope");
    expect(state).toEqual({ status: "error", message: DISCOUNT_INVALID_MESSAGE, signIn: false, code: "nope" });
    expect(writeDiscountCode).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says why when the cart is all sale items, stores nothing and still counts the attempt", async () => {
    validateDiscountCode.mockResolvedValue({ ok: false, reason: "sale", message: DISCOUNT_SALE_MESSAGE });
    const state = await apply("SPRING10");
    expect(state).toEqual({ status: "error", message: DISCOUNT_SALE_MESSAGE, signIn: false, code: "SPRING10" });
    expect(consumeRateLimit).toHaveBeenCalledTimes(1);
    expect(writeDiscountCode).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("tells a guest to sign in for a promo code, and stores nothing", async () => {
    validateDiscountCode.mockResolvedValue({ ok: false, reason: "sign_in", message: DISCOUNT_SIGN_IN_MESSAGE });
    const state = await apply("SPRING10");
    expect(state).toEqual({ status: "error", message: DISCOUNT_SIGN_IN_MESSAGE, signIn: true, code: "SPRING10" });
    expect(writeDiscountCode).not.toHaveBeenCalled();
  });

  it("echoes at most 20 characters of what was typed", async () => {
    validateDiscountCode.mockResolvedValue({ ok: false, reason: "invalid", message: DISCOUNT_INVALID_MESSAGE });
    const state = await apply("x".repeat(500));
    expect(state.code).toHaveLength(20);
  });

  describe("rate limit", () => {
    it("counts every attempt per IP (never the raw IP in a stored key is the limiter's job) and, signed in, per customer", async () => {
      await apply("one");
      expect(consumeRateLimit).toHaveBeenCalledTimes(1);
      expect(consumeRateLimit).toHaveBeenCalledWith({ marker: "db" }, "discount:203.0.113.9", DISCOUNT_APPLY_IP_LIMIT);

      currentCustomerId.mockResolvedValue(42);
      await apply("two");
      expect(consumeRateLimit).toHaveBeenCalledWith(
        { marker: "db" },
        "discount-customer:42",
        DISCOUNT_APPLY_CUSTOMER_LIMIT,
      );
    });

    it("refuses with a friendly wait time, before looking at the code, when the IP is limited", async () => {
      consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 400 });
      const state = await apply("SPRING10");
      expect(state.message).toMatch(/too many tries/i);
      expect(state.message).toMatch(/7 minutes/);
      expect(validateDiscountCode).not.toHaveBeenCalled();
      expect(writeDiscountCode).not.toHaveBeenCalled();
    });

    it("refuses when only the customer is limited, even from a fresh IP", async () => {
      currentCustomerId.mockResolvedValue(42);
      consumeRateLimit
        .mockResolvedValueOnce({ allowed: true })
        .mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 });
      const state = await apply("SPRING10");
      expect(state.message).toMatch(/too many tries/i);
      expect(state.message).toMatch(/a minute/);
      expect(validateDiscountCode).not.toHaveBeenCalled();
    });

    it("allows 10 attempts per window and refuses the 11th (using the real limits)", async () => {
      expect(DISCOUNT_APPLY_IP_LIMIT).toEqual({ limit: 10, windowSeconds: 600 });
      let hits = 0;
      consumeRateLimit.mockImplementation(async (_db: unknown, _key: string, rule: { limit: number }) =>
        ++hits <= rule.limit ? { allowed: true } : { allowed: false, retryAfterSeconds: 120 },
      );
      validateDiscountCode.mockResolvedValue({ ok: false, reason: "invalid", message: DISCOUNT_INVALID_MESSAGE });

      for (let i = 0; i < 10; i++) expect((await apply(`guess${i}`)).message).toBe(DISCOUNT_INVALID_MESSAGE);
      expect((await apply("guess10")).message).toMatch(/too many tries/i);
      expect(validateDiscountCode).toHaveBeenCalledTimes(10);
    });
  });
});

describe("removeDiscountAction", () => {
  it("clears the cookie and refreshes the cart", async () => {
    await removeDiscountAction();
    expect(clearDiscountCode).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
