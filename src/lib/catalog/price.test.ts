import { describe, expect, it } from "vitest";
import { isOnSale, lowestPoint, pricesDiffer } from "./price";

describe("lowestPoint", () => {
  it("is null for no variants", () => {
    expect(lowestPoint([])).toBeNull();
  });

  it("picks the cheapest charged price together with its own original price", () => {
    const sale = { priceCents: 9180, compareAtCents: 10800 };
    const cheap = { priceCents: 5000, compareAtCents: null };
    expect(lowestPoint([sale, cheap])).toBe(cheap);
    expect(lowestPoint([cheap, { priceCents: 5000, compareAtCents: 6000 }])).toEqual({
      priceCents: 5000,
      compareAtCents: 6000,
    });
  });
});

describe("isOnSale and pricesDiffer", () => {
  it("a variant is on sale when it has an original price", () => {
    expect(isOnSale({ compareAtCents: 10800 })).toBe(true);
    expect(isOnSale({ compareAtCents: null })).toBe(false);
  });

  it("says when charged prices differ", () => {
    expect(pricesDiffer([])).toBe(false);
    expect(pricesDiffer([2800, 2800])).toBe(false);
    expect(pricesDiffer([2800, 3200])).toBe(true);
  });
});
