import { describe, expect, it } from "vitest";
import {
  centsToInput,
  collectionSchema,
  imageDetailsSchema,
  moveItem,
  parseDollarsToCents,
  parseInches,
  parseStock,
  parseWeightOz,
  productSchema,
  variantSchema,
} from "./parse";
import { slugify } from "./slug";

describe("parseDollarsToCents", () => {
  it.each([
    ["28", 2800],
    ["28.5", 2850],
    ["28.50", 2850],
    ["$28.00", 2800],
    ["1,234.50", 123450],
    [" 0.99 ", 99],
    ["19.99", 1999],
    ["0.07", 7],
  ])("reads %s as %i cents", (input, cents) => {
    expect(parseDollarsToCents(input)).toBe(cents);
  });

  it.each(["", " ", "abc", "-5", "5.", ".5", "1.234", "0", "0.00", "12abc", "1e3", "NaN", "100000.01", "9999999999999999"])(
    "rejects %j",
    (input) => {
      expect(parseDollarsToCents(input)).toBeNull();
    },
  );

  it("never goes through floating point (19.99 stays 1999, 1.15 stays 115)", () => {
    expect(parseDollarsToCents("1.15")).toBe(115);
    expect(parseDollarsToCents("4.35")).toBe(435);
  });

  it("round-trips with centsToInput", () => {
    for (const cents of [1, 99, 100, 2800, 123456]) {
      expect(parseDollarsToCents(centsToInput(cents))).toBe(cents);
    }
  });
});

describe("parseStock", () => {
  it("accepts whole numbers of 0 or more", () => {
    expect(parseStock("0")).toBe(0);
    expect(parseStock(" 12 ")).toBe(12);
  });

  it.each(["-1", "1.5", "", "abc", "2000000", "1e2"])("rejects %j (stock can't be negative or fractional)", (input) => {
    expect(parseStock(input)).toBeNull();
  });
});

describe("slugify", () => {
  it.each([
    ["Soft Tee (Navy)", "soft-tee-navy"],
    ["  Crème Brûlée  ", "creme-brulee"],
    ["Rock & Roll", "rock-and-roll"],
    ["---", ""],
    ["Ünïcode!!", "unicode"],
  ])("%j -> %j", (input, slug) => {
    expect(slugify(input)).toBe(slug);
  });

  it("caps the length without leaving a trailing dash", () => {
    const slug = slugify(`${"a".repeat(79)} b`);
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("parseWeightOz", () => {
  it.each([
    ["14", 14],
    ["6.5", 6.5],
    ["6.25 oz", 6.25],
    [" 0.1 ", 0.1],
    ["400", 400],
  ])("reads %s as %s oz", (text, ounces) => {
    expect(parseWeightOz(text)).toBe(ounces);
  });

  it.each(["", "0", "0.05", "-1", "400.01", "abc", "1,5", "3 lb"])("rejects %s", (text) => {
    expect(parseWeightOz(text)).toBeNull();
  });
});

describe("parseInches", () => {
  it.each([
    ["11", 11],
    ["1.5", 1.5],
    ["9 in", 9],
    ['2"', 2],
    ["60", 60],
  ])("reads %s as %s inches", (text, inches) => {
    expect(parseInches(text)).toBe(inches);
  });

  it.each(["", "0", "0.05", "-1", "60.5", "abc", "1,5"])("rejects %s", (text) => {
    expect(parseInches(text)).toBeNull();
  });
});

describe("moveItem", () => {
  it("swaps with a neighbour and leaves the input alone", () => {
    const list = ["a", "b", "c"];
    expect(moveItem(list, 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(list, 1, 1)).toEqual(["a", "c", "b"]);
    expect(list).toEqual(["a", "b", "c"]);
  });

  it("does nothing at the ends or for a bad index", () => {
    expect(moveItem(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], 5, -1)).toEqual(["a", "b"]);
  });
});

describe("variantSchema", () => {
  const good = { size: "M", color: "Navy", sku: "TEE-NAVY-M", price: "28.00", stock: "5", weight: "14", length: "11", width: "9", height: "2", position: "0" };

  it("turns dollars into cents and stock and weight into numbers", () => {
    expect(variantSchema.parse(good)).toMatchObject({
      price: 2800,
      stock: 5,
      weight: 14,
      length: 11,
      width: 9,
      height: 2,
      sku: "TEE-NAVY-M",
    });
  });

  it("requires all three folded dimensions, with plain messages", () => {
    for (const side of ["length", "width", "height"] as const) {
      const result = variantSchema.safeParse({ ...good, [side]: "" });
      expect(result.success, side).toBe(false);
      expect(result.error?.issues[0].path).toEqual([side]);
      expect(result.error?.issues[0].message).toContain(`folded ${side} in inches`);
      const { [side]: _removed, ...without } = good;
      void _removed;
      expect(variantSchema.safeParse(without).success, `${side} missing`).toBe(false);
    }
  });

  it("accepts decimal dimensions and rejects zero, negative, huge and junk ones", () => {
    expect(variantSchema.parse({ ...good, height: "1.5" }).height).toBe(1.5);
    for (const length of ["0", "-2", "61", "long", "1e1", "2.555"]) {
      expect(variantSchema.safeParse({ ...good, length }).success, length).toBe(false);
    }
  });

  it("requires a weight, with a plain message", () => {
    const missing = variantSchema.safeParse({ ...good, weight: "" });
    expect(missing.success).toBe(false);
    expect(missing.error?.issues[0].path).toEqual(["weight"]);
    expect(missing.error?.issues[0].message).toMatch(/weight in ounces/);
    const { weight: _weight, ...withoutWeight } = good;
    void _weight;
    expect(variantSchema.safeParse(withoutWeight).success).toBe(false);
  });

  it("accepts decimal weights and rejects zero, negative, huge and junk ones", () => {
    expect(variantSchema.parse({ ...good, weight: "6.5" }).weight).toBe(6.5);
    for (const weight of ["0", "-2", "401", "heavy", "1e2", "6.555"]) {
      expect(variantSchema.safeParse({ ...good, weight }).success, weight).toBe(false);
    }
  });

  it("rejects negative stock with a friendly message", () => {
    const result = variantSchema.safeParse({ ...good, stock: "-3" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(["stock"]);
    expect(result.error?.issues[0].message).toMatch(/whole number/);
  });

  it("rejects bad prices, blank sizes and SKUs with spaces", () => {
    expect(variantSchema.safeParse({ ...good, price: "twenty" }).success).toBe(false);
    expect(variantSchema.safeParse({ ...good, price: "0" }).success).toBe(false);
    expect(variantSchema.safeParse({ ...good, size: "  " }).success).toBe(false);
    expect(variantSchema.safeParse({ ...good, sku: "has space" }).success).toBe(false);
  });

  it("reads the stock the page was loaded with, if sent", () => {
    expect(variantSchema.parse({ ...good, stockWas: "9" }).stockWas).toBe(9);
    expect(variantSchema.parse(good).stockWas).toBeUndefined();
    expect(variantSchema.parse({ ...good, stockWas: "junk" }).stockWas).toBeUndefined();
  });
});

describe("productSchema, collectionSchema, imageDetailsSchema", () => {
  const product = {
    name: "  Soft Tee ",
    slug: "",
    description: "",
    status: "draft",
    collectionIds: ["1", "2"],
  };

  it("trims, defaults the tax code and coerces collection ids", () => {
    expect(productSchema.parse(product)).toMatchObject({
      name: "Soft Tee",
      stripeTaxCode: "txcd_30011000",
      collectionIds: [1, 2],
    });
  });

  it("rejects an unknown status, a blank name and a malformed tax code", () => {
    expect(productSchema.safeParse({ ...product, status: "deleted" }).success).toBe(false);
    expect(productSchema.safeParse({ ...product, name: "   " }).success).toBe(false);
    expect(productSchema.safeParse({ ...product, stripeTaxCode: "abc" }).success).toBe(false);
    expect(productSchema.safeParse({ ...product, collectionIds: ["x"] }).success).toBe(false);
  });

  it("validates collections and image details", () => {
    expect(collectionSchema.safeParse({ name: "", slug: "", description: "" }).success).toBe(false);
    expect(imageDetailsSchema.safeParse({ alt: "a".repeat(301), color: "" }).success).toBe(false);
    expect(imageDetailsSchema.parse({ alt: " Front ", color: "" }).alt).toBe("Front");
  });
});
