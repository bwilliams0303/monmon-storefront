import { describe, expect, it } from "vitest";
import {
  CODES_SKIP_SALE_ITEMS,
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
  it("has the old no-codes-on-sale rule switched off", () => {
    expect(CODES_SKIP_SALE_ITEMS).toBe(false);
  });

  it("skips sale items for no kind of code", () => {
    for (const kind of ["promo", "thank_you", "welcome", "store_credit"]) expect(skipsSaleItems(kind)).toBe(false);
  });

  it("reaches every line, sale items included, for every kind of code", () => {
    const lines = [sale(9180), full(2800)];
    for (const kind of ["promo", "thank_you", "welcome", "store_credit"]) {
      expect(reachedLines(lines, kind)).toEqual(lines);
    }
  });

  it("never reaches nothing, even in a cart where everything is on sale", () => {
    expect(codeReachesNothing([sale(9180), sale(5440)], "promo")).toBe(false);
    expect(codeReachesNothing([sale(9180), full(2800)], "promo")).toBe(false);
    expect(codeReachesNothing([full(2800)], "promo")).toBe(false);
    expect(codeReachesNothing([sale(9180)], "store_credit")).toBe(false);
    expect(codeReachesNothing([], "promo")).toBe(false);
  });

  it("never needs a one-off coupon, because no lines are left out", () => {
    expect(reachesSomeLines([sale(9180), full(2800)], "promo")).toBe(false);
    expect(reachesSomeLines([sale(9180)], "promo")).toBe(false);
    expect(reachesSomeLines([full(2800), full(1000)], "promo")).toBe(false);
    expect(reachesSomeLines([sale(9180), full(2800)], "store_credit")).toBe(false);
  });
});

describe("what a code takes off", () => {
  it("takes a percent off the whole cart in a mixed cart", () => {
    // $91.80 sale set + two $28 tees: 10% of $147.80.
    expect(discountOffCents([sale(9180), full(5600)], percent(10))).toBe(918 + 560);
    expect(itemsTotalAfterCode([sale(9180), full(5600)], percent(10))).toBe(9180 + 5600 - 918 - 560);
  });

  it("takes the whole percent off a cart with no sale items", () => {
    expect(discountOffCents([full(2800), full(6400)], percent(15))).toBe(420 + 960);
  });

  it("takes a percent off an all-sale cart", () => {
    expect(discountOffCents([sale(9180), sale(5440)], percent(10))).toBe(918 + 544);
    expect(itemsTotalAfterCode([sale(9180), sale(5440)], percent(10))).toBe(14620 - 918 - 544);
  });

  it("caps an amount-off code at the whole cart", () => {
    expect(discountOffCents([sale(9180), full(2800)], amount(5000))).toBe(5000);
    expect(itemsTotalAfterCode([sale(9180), full(2800)], amount(5000))).toBe(6980);
    expect(discountOffCents([sale(9180), full(2800)], amount(20000))).toBe(11980);
    expect(discountOffCents([sale(9180)], amount(20000))).toBe(9180);
  });

  it("treats store credit the same way", () => {
    expect(discountOffCents([sale(9180), full(2800)], amount(5000, "store_credit"))).toBe(5000);
    expect(discountOffCents([sale(9180)], amount(20000, "store_credit"))).toBe(9180);
    expect(discountOffCents([sale(9180), full(2800)], percent(10, "store_credit"))).toBe(918 + 280);
  });

  it("rounds each line to the nearest cent, halves up, like Stripe", () => {
    // 15% of $1.10 = 16.5 -> 17; 15% of $2.30 = 34.5 -> 35; 15% of $99.99 = 1499.85 -> 1500.
    expect(discountOffCents([full(110), full(230)], percent(15))).toBe(17 + 35);
    // A sale line in between is rounded the same way and counts too.
    expect(discountOffCents([full(110), sale(9999), full(230)], percent(15))).toBe(17 + 1500 + 35);
  });

  it("without a code leaves the items total alone", () => {
    expect(itemsTotalAfterCode([sale(9180), full(2800)])).toBe(11980);
    expect(itemsTotalAfterCode([sale(9180), full(2800)], null)).toBe(11980);
  });

  it("counts free shipping on the whole-cart total after the code", () => {
    // $91.80 sale + $90 tee is $181.80. A 50% code takes $90.90: $90.90, under $150.
    // A 10% code takes $18.18: $163.62, over it.
    expect(itemsTotalAfterCode([sale(9180), full(9000)], percent(50))).toBe(9090);
    expect(itemsTotalAfterCode([sale(9180), full(9000)], percent(10))).toBe(16362);
  });
});
