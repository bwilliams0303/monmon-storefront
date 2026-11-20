import { describe, expect, it } from "vitest";
import {
  centsToInput,
  collectionSchema,
  idSchema,
  imageDetailsSchema,
  moveItem,
  parseDollarsToCents,
  parseStock,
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

  it.each([
    "",
    " ",
    "abc",
    "-5",
    "5.",
    ".5",
    "1.234",
    "0",
    "0.00",
    "12abc",
    "1e3",
    "NaN",
    "100000.01",
    "9999999999999999",
  ])("rejects %j", (input) => {
    expect(parseDollarsToCents(input)).toBeNull();
  });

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

  it.each(["-1", "1.5", "", "abc", "2000000", "1e2"])(
    "rejects %j (stock can't be negative or fractional)",
    (input) => {
      expect(parseStock(input)).toBeNull();
    },
  );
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
  const good = {
    size: "M",
    color: "Navy",
    sku: "TEE-NAVY-M",
    price: "28.00",
    stock: "5",
    position: "0",
  };

  it("turns dollars into cents and stock into a number", () => {
    expect(variantSchema.parse(good)).toMatchObject({
      price: 2800,
      stock: 5,
      sku: "TEE-NAVY-M",
    });
  });

  it("rejects negative stock with a friendly message", () => {
    const result = variantSchema.safeParse({ ...good, stock: "-3" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(["stock"]);
    expect(result.error?.issues[0].message).toMatch(/whole number/);
  });

  it("rejects bad prices, blank sizes and SKUs with spaces", () => {
    expect(variantSchema.safeParse({ ...good, price: "twenty" }).success).toBe(
      false,
    );
    expect(variantSchema.safeParse({ ...good, price: "0" }).success).toBe(
      false,
    );
    expect(variantSchema.safeParse({ ...good, size: "  " }).success).toBe(
      false,
    );
    expect(variantSchema.safeParse({ ...good, sku: "has space" }).success).toBe(
      false,
    );
  });

  describe("original price (optional)", () => {
    it("is null when left blank or missing", () => {
      expect(variantSchema.parse(good).compareAt).toBeNull();
      expect(
        variantSchema.parse({ ...good, compareAt: "  " }).compareAt,
      ).toBeNull();
    });

    it("turns dollars into cents when it is higher than the price", () => {
      expect(
        variantSchema.parse({ ...good, price: "91.80", compareAt: "$108" })
          .compareAt,
      ).toBe(10800);
    });

    it("says in plain words when it is not higher than the price", () => {
      for (const compareAt of ["28.00", "20", "28"]) {
        const result = variantSchema.safeParse({ ...good, compareAt });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]).toMatchObject({
          path: ["compareAt"],
          message: "The original price must be higher than the price.",
        });
      }
    });

    it("rejects something that is not a price", () => {
      const result = variantSchema.safeParse({ ...good, compareAt: "lots" });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].path).toEqual(["compareAt"]);
    });
  });

  it("reads the stock the page was loaded with, if sent", () => {
    expect(variantSchema.parse({ ...good, stockWas: "9" }).stockWas).toBe(9);
    expect(variantSchema.parse(good).stockWas).toBeUndefined();
    expect(
      variantSchema.parse({ ...good, stockWas: "junk" }).stockWas,
    ).toBeUndefined();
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
    expect(
      productSchema.safeParse({ ...product, status: "deleted" }).success,
    ).toBe(false);
    expect(productSchema.safeParse({ ...product, name: "   " }).success).toBe(
      false,
    );
    expect(
      productSchema.safeParse({ ...product, stripeTaxCode: "abc" }).success,
    ).toBe(false);
    expect(
      productSchema.safeParse({ ...product, collectionIds: ["x"] }).success,
    ).toBe(false);
  });

  it("validates collections and image details", () => {
    expect(
      collectionSchema.safeParse({ name: "", slug: "", description: "" })
        .success,
    ).toBe(false);
    expect(
      imageDetailsSchema.safeParse({ alt: "a".repeat(301), color: "" }).success,
    ).toBe(false);
    expect(imageDetailsSchema.parse({ alt: " Front ", color: "" }).alt).toBe(
      "Front",
    );
    expect(imageDetailsSchema.safeParse({ alt: "  ", color: "" }).success).toBe(
      false,
    );
  });
});

describe("idSchema", () => {
  it("accepts ids up to the Postgres int4 maximum and refuses larger ones", () => {
    expect(idSchema.safeParse("2147483647").success).toBe(true);
    expect(idSchema.safeParse("2147483648").success).toBe(false);
  });
});
