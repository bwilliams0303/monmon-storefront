import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { freeShippingMessage, itemsTotalAfterDiscount, qualifiesForFreeShipping } from "./free-shipping";

// The usual rules, as they are after the Black Friday free-shipping promotion ends.
const AFTER_PROMO = new Date("2026-12-05T12:00:00Z");
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AFTER_PROMO);
});
afterAll(() => {
  vi.useRealTimers();
});

describe("Black Friday: every order ships free until the sale ends", () => {
  const during = new Date("2026-11-27T12:00:00Z");
  const lastMinute = new Date("2026-11-30T06:59:00Z");
  const after = new Date("2026-11-30T07:00:00Z");

  it("qualifies any total during the promotion and goes back to $150 afterwards", () => {
    for (const total of [0, 100, 3200, 14999, 15000]) {
      expect(qualifiesForFreeShipping(total, during)).toBe(true);
      expect(qualifiesForFreeShipping(total, lastMinute)).toBe(true);
    }
    expect(qualifiesForFreeShipping(14999, after)).toBe(false);
    expect(qualifiesForFreeShipping(15000, after)).toBe(true);
  });

  it("says so in the cart, with or without a code", () => {
    const message = "Standard shipping is free on every order through Sunday, November 29.";
    expect(freeShippingMessage(3200, false, during)).toBe(message);
    expect(freeShippingMessage(3200, true, during)).toBe(message);
    expect(freeShippingMessage(20000, false, during)).toBe(message);
    expect(freeShippingMessage(3200, false, after)).toBe("Add $118.00 more for free standard shipping.");
  });
});

const percent = (p: number) => ({ percentOff: p, amountOffCents: null });
const amount = (c: number) => ({ percentOff: null, amountOffCents: c });

describe("qualifiesForFreeShipping (the $150 boundary)", () => {
  it("is false just under, true at and over the threshold", () => {
    expect(qualifiesForFreeShipping(14999)).toBe(false);
    expect(qualifiesForFreeShipping(15000)).toBe(true);
    expect(qualifiesForFreeShipping(15001)).toBe(true);
    expect(qualifiesForFreeShipping(0)).toBe(false);
  });
});

describe("free shipping after discounts ($150 threshold)", () => {
  it("is free at and above $150 and not below, with no code", () => {
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([14999]))).toBe(false);
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([15000]))).toBe(true);
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([7500, 7500]))).toBe(true);
  });

  it("counts a percent code before deciding", () => {
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([16000], percent(10)))).toBe(false); // $144
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([16667], percent(10)))).toBe(true); // 16667 - 1667 = 15000
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([16666], percent(10)))).toBe(false); // 16666 - 1667 = 14999
  });

  it("counts an amount code before deciding", () => {
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([16000], amount(1000)))).toBe(true); // exactly $150
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([16000], amount(1001)))).toBe(false);
  });

  it("a $160 cart with a code taking it under $150 gets no free shipping", () => {
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([8000, 8000], amount(3500)))).toBe(false);
    expect(qualifiesForFreeShipping(itemsTotalAfterDiscount([8000, 8000], percent(20)))).toBe(false);
  });

  it("caps an amount code at the items total", () => {
    expect(itemsTotalAfterDiscount([2000], amount(5000))).toBe(0);
    expect(itemsTotalAfterDiscount([2000], percent(100))).toBe(0);
  });

  it("rounds a percent code per line to the nearest cent, halves up", () => {
    // 15% of 1033 = 154.95 -> 155; 15% of 1030 = 154.5 -> 155
    expect(itemsTotalAfterDiscount([1033, 1030], percent(15))).toBe(1033 + 1030 - 155 - 155);
  });
});

describe("freeShippingMessage", () => {
  it("says the order qualifies for free standard shipping at or over $150", () => {
    expect(freeShippingMessage(15000, false)).toBe("Your order qualifies for free standard shipping.");
    expect(freeShippingMessage(15000, true)).toBe("Your order qualifies for free standard shipping.");
  });

  it("shows the gap with no code", () => {
    expect(freeShippingMessage(3200, false)).toBe("Add $118.00 more for free standard shipping.");
  });

  it("explains the threshold counts after discounts when a code is applied", () => {
    expect(freeShippingMessage(14700, true)).toBe(
      "Free standard shipping starts at $150.00 after discounts. You're $3.00 away.",
    );
  });
});
