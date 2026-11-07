import { describe, expect, it } from "vitest";
import {
  codeReachesNothing,
  discountOffCents,
  itemsTotalAfterCode,
  reachedLines,
  reachesSomeLines,
  skipsSaleItems,
  type DiscountLine,
} from "./sale";

const sale = (totalCents: number): DiscountLine => ({ totalCents, onSale: true });
const full = (totalCents: number): DiscountLine => ({ totalCents, onSale: false });
const percent = (percentOff: number, kind = "promo") => ({ kind, percentOff, amountOffCents: null });
const amount = (amountOffCents: number, kind = "promo") => ({ kind, percentOff: null, amountOffCents });

describe("which lines a code reaches", () => {
  it("skips sale items for every kind of code except store credit", () => {
    for (const kind of ["promo", "thank_you", "welcome"]) expect(skipsSaleItems(kind)).toBe(true);
    expect(skipsSaleItems("store_credit")).toBe(false);
  });

  it("reaches only the full-price lines, or every line for store credit", () => {
    const lines = [sale(9180), full(2800)];
    expect(reachedLines(lines, "promo")).toEqual([full(2800)]);
    expect(reachedLines(lines, "store_credit")).toEqual(lines);
  });

  it("reaches nothing only in a cart where everything is on sale", () => {
    expect(codeReachesNothing([sale(9180), sale(5440)], "promo")).toBe(true);
    expect(codeReachesNothing([sale(9180), full(2800)], "promo")).toBe(false);
    expect(codeReachesNothing([full(2800)], "promo")).toBe(false);
    expect(codeReachesNothing([sale(9180)], "store_credit")).toBe(false);
    expect(codeReachesNothing([], "promo")).toBe(false); // an empty cart is not "all sale"
  });

  it("needs a one-off coupon only when some lines are left out", () => {
    expect(reachesSomeLines([sale(9180), full(2800)], "promo")).toBe(true);
    expect(reachesSomeLines([full(2800), full(1000)], "promo")).toBe(false);
    expect(reachesSomeLines([sale(9180), full(2800)], "store_credit")).toBe(false);
  });
});

describe("what a code takes off", () => {
  it("takes a percent off the full-price items only in a mixed cart", () => {
    // $91.80 sale set + two $28 tees: 10% of $56, not of $147.80.
    expect(discountOffCents([sale(9180), full(5600)], percent(10))).toBe(560);
    expect(itemsTotalAfterCode([sale(9180), full(5600)], percent(10))).toBe(9180 + 5600 - 560);
  });

  it("takes the whole percent off a cart with no sale items, as before", () => {
    expect(discountOffCents([full(2800), full(6400)], percent(15))).toBe(420 + 960);
  });

  it("takes nothing off an all-sale cart", () => {
    expect(discountOffCents([sale(9180), sale(5440)], percent(10))).toBe(0);
    expect(itemsTotalAfterCode([sale(9180), sale(5440)], percent(10))).toBe(14620);
  });

  it("caps an amount-off code at the full-price subtotal, not the whole cart", () => {
    expect(discountOffCents([sale(9180), full(2800)], amount(5000))).toBe(2800);
    expect(itemsTotalAfterCode([sale(9180), full(2800)], amount(5000))).toBe(9180);
    expect(discountOffCents([sale(9180), full(2800)], amount(1000))).toBe(1000);
  });

  it("lets store credit take money off sale items too", () => {
    expect(discountOffCents([sale(9180), full(2800)], amount(5000, "store_credit"))).toBe(5000);
    expect(discountOffCents([sale(9180)], amount(20000, "store_credit"))).toBe(9180);
    expect(discountOffCents([sale(9180), full(2800)], percent(10, "store_credit"))).toBe(918 + 280);
  });

  it("rounds each line to the nearest cent, halves up, like Stripe", () => {
    // 15% of $1.10 = 16.5 -> 17; 15% of $2.30 = 34.5 -> 35; summed per line.
    expect(discountOffCents([full(110), full(230)], percent(15))).toBe(17 + 35);
    // A sale line in between changes nothing.
    expect(discountOffCents([full(110), sale(9999), full(230)], percent(15))).toBe(17 + 35);
  });

  it("without a code leaves the items total alone", () => {
    expect(itemsTotalAfterCode([sale(9180), full(2800)])).toBe(11980);
    expect(itemsTotalAfterCode([sale(9180), full(2800)], null)).toBe(11980);
  });

  it("counts free shipping on the corrected total", () => {
    // $91.80 sale + $60 tee is $151.80. A 50% code takes $30 (not $75.90): $121.80, still over $120.
    // A 60% code takes $36: $115.80, under it.
    expect(itemsTotalAfterCode([sale(9180), full(6000)], percent(50))).toBe(12180);
    expect(itemsTotalAfterCode([sale(9180), full(6000)], percent(60))).toBe(11580);
  });
});
