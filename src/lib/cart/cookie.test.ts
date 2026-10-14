import { describe, expect, it } from "vitest";
import { STORE_CONFIG } from "@/lib/store-config";
import {
  cartItemCount,
  cartLineInputSchema,
  normalizeCart,
  parseCart,
  serializeCart,
  setLineQuantity,
} from "./cookie";

const max = STORE_CONFIG.maxQuantityPerLine;

describe("parseCart", () => {
  it("returns an empty cart for missing, malformed or non-array values", () => {
    expect(parseCart(undefined)).toEqual([]);
    expect(parseCart("")).toEqual([]);
    expect(parseCart("not json")).toEqual([]);
    expect(parseCart('{"variantId":1,"quantity":1}')).toEqual([]);
    expect(parseCart("null")).toEqual([]);
    expect(parseCart("42")).toEqual([]);
  });

  it("parses valid lines", () => {
    expect(parseCart('[{"variantId":3,"quantity":2}]')).toEqual([
      { variantId: 3, quantity: 2 },
    ]);
  });

  it("drops invalid lines but keeps valid ones", () => {
    const raw = JSON.stringify([
      { variantId: 1, quantity: 1 },
      { variantId: "2", quantity: 1 },
      { variantId: 3, quantity: 0 },
      { variantId: 4, quantity: -1 },
      { variantId: 5, quantity: 1.5 },
      { variantId: 0, quantity: 1 },
      { variantId: 99999999999, quantity: 1 },
      { variantId: 6 },
      null,
      "x",
      { variantId: 7, quantity: 2 },
    ]);
    expect(parseCart(raw)).toEqual([
      { variantId: 1, quantity: 1 },
      { variantId: 7, quantity: 2 },
    ]);
  });

  it("ignores extra fields such as a client-sent price", () => {
    const parsed = parseCart('[{"variantId":1,"quantity":1,"priceCents":1}]');
    expect(parsed).toEqual([{ variantId: 1, quantity: 1 }]);
    expect(Object.keys(parsed[0])).toEqual(["variantId", "quantity"]);
  });

  it("merges duplicate lines and clamps quantity", () => {
    const raw = JSON.stringify([
      { variantId: 1, quantity: 4 },
      { variantId: 2, quantity: 1 },
      { variantId: 1, quantity: 9 },
    ]);
    expect(parseCart(raw)).toEqual([
      { variantId: 1, quantity: max },
      { variantId: 2, quantity: 1 },
    ]);
  });

  it("caps the number of lines", () => {
    const lines = Array.from({ length: STORE_CONFIG.maxCartLines + 5 }, (_, i) => ({
      variantId: i + 1,
      quantity: 1,
    }));
    expect(parseCart(JSON.stringify(lines))).toHaveLength(STORE_CONFIG.maxCartLines);
  });
});

describe("normalizeCart / serializeCart", () => {
  it("round-trips", () => {
    const lines = [
      { variantId: 2, quantity: 1 },
      { variantId: 1, quantity: 3 },
    ];
    expect(parseCart(serializeCart(lines))).toEqual(lines);
  });

  it("serializes only variantId and quantity", () => {
    const withExtra = [{ variantId: 1, quantity: 1, priceCents: 1 }];
    expect(serializeCart(withExtra)).toBe('[{"variantId":1,"quantity":1}]');
    expect(normalizeCart([])).toEqual([]);
  });
});

describe("setLineQuantity", () => {
  const base = [
    { variantId: 1, quantity: 1 },
    { variantId: 2, quantity: 2 },
  ];

  it("updates in place and keeps order", () => {
    expect(setLineQuantity(base, 1, 5)).toEqual([
      { variantId: 1, quantity: 5 },
      { variantId: 2, quantity: 2 },
    ]);
  });

  it("appends new variants", () => {
    expect(setLineQuantity(base, 3, 1)).toEqual([...base, { variantId: 3, quantity: 1 }]);
  });

  it("removes at zero and clamps above the max", () => {
    expect(setLineQuantity(base, 1, 0)).toEqual([{ variantId: 2, quantity: 2 }]);
    expect(setLineQuantity(base, 2, 999)[1].quantity).toBe(max);
  });
});

describe("cartItemCount", () => {
  it("sums quantities", () => {
    expect(cartItemCount([])).toBe(0);
    expect(
      cartItemCount([
        { variantId: 1, quantity: 2 },
        { variantId: 2, quantity: 3 },
      ]),
    ).toBe(5);
  });
});

describe("cartLineInputSchema", () => {
  it("accepts form-style strings and rejects out-of-range values", () => {
    expect(cartLineInputSchema.parse({ variantId: "4", quantity: "2" })).toEqual({
      variantId: 4,
      quantity: 2,
    });
    expect(cartLineInputSchema.safeParse({ variantId: 4, quantity: 0 }).success).toBe(false);
    expect(cartLineInputSchema.safeParse({ variantId: 4, quantity: max + 1 }).success).toBe(
      false,
    );
    expect(cartLineInputSchema.safeParse({ variantId: -1, quantity: 1 }).success).toBe(false);
    expect(cartLineInputSchema.safeParse({ variantId: "abc", quantity: 1 }).success).toBe(
      false,
    );
  });
});
