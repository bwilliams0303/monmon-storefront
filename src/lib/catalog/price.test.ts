import { describe, expect, it } from "vitest";
import { isOnSale, lowestPoint, pricesDiffer } from "./price";

describe("lowestPoint", () => {
  it("is null for no variants", () => {
    expect(lowestPoint([])).toBeNull();
  });

  it("picks the cheapest charged price together with its own original price", () => {
    const sale = { priceCents: 9180, compareAtCents: 10800 };
    const cheap = { priceCents: 5000, compareAtCents: null };
    expect(lowestPoint([sale, cheap])).toEqual(cheap);
    expect(lowestPoint([cheap, { priceCents: 5000, compareAtCents: 6000 }])).toEqual({
      priceCents: 5000,
      compareAtCents: 6000,
    });
  });
});

describe("lowestPoint with database rows", () => {
  it("returns only the two price fields", () => {
    const row = { id: 3, productId: 9, priceCents: 4080, compareAtCents: 4800 };
    expect(lowestPoint([row])).toEqual({ priceCents: 4080, compareAtCents: 4800 });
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
