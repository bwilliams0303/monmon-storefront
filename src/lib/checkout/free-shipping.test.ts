import { describe, expect, it } from "vitest";
import { freeShippingEligible, freeShippingMessage, itemsTotalAfterDiscount } from "./free-shipping";

const percent = (p: number) => ({ percentOff: p, amountOffCents: null });
const amount = (c: number) => ({ percentOff: null, amountOffCents: c });

describe("freeShippingEligible ($120 threshold, after discounts)", () => {
  it("is free at and above $120 and not below, with no code", () => {
    expect(freeShippingEligible([11999])).toBe(false);
    expect(freeShippingEligible([12000])).toBe(true);
    expect(freeShippingEligible([6000, 7000])).toBe(true);
  });

  it("counts a percent code before deciding", () => {
    expect(freeShippingEligible([13000], percent(10))).toBe(false); // $117
    expect(freeShippingEligible([13333], percent(10))).toBe(true); // 13333 - 1333 = 12000
    expect(freeShippingEligible([13332], percent(10))).toBe(false); // 13332 - 1333 = 11999
  });

  it("counts an amount code before deciding", () => {
    expect(freeShippingEligible([13000], amount(1000))).toBe(true); // exactly $120
    expect(freeShippingEligible([13000], amount(1001))).toBe(false);
  });

  it("a $130 cart with a code taking it under $120 gets no free shipping", () => {
    expect(freeShippingEligible([6500, 6500], amount(1500))).toBe(false);
    expect(freeShippingEligible([6500, 6500], percent(20))).toBe(false);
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
  it("says the order ships free at or over $120", () => {
    expect(freeShippingMessage(12000, false)).toBe("Your order ships free.");
    expect(freeShippingMessage(12000, true)).toBe("Your order ships free.");
  });

  it("shows the gap with no code", () => {
    expect(freeShippingMessage(3200, false)).toBe("Add $88.00 more for free shipping.");
  });

  it("explains the threshold counts after discounts when a code is applied", () => {
    expect(freeShippingMessage(11700, true)).toBe(
      "Free shipping starts at $120.00 after discounts. You're $3.00 away.",
    );
  });
});
