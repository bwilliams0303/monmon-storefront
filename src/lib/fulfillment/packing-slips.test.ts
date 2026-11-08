import { describe, expect, it } from "vitest";
import { renderPackingSlips, type SlipSize } from "./packing-slips";
import { pageSizes, pageTexts } from "./test-utils";
import type { PrintableItem, PrintableOrder } from "./types";

const options = (size?: SlipSize) => ({ size, storeName: "MonMon", siteUrl: "https://shop.example" });

const order = (id: number, items: PrintableItem[], extra: Partial<PrintableOrder> = {}): PrintableOrder => ({
  id,
  createdAt: new Date("2026-10-01T18:00:00Z"),
  customerName: "Jane Buyer",
  shippingAddress: {
    name: "Jane Buyer",
    line1: "123 Fake St",
    line2: "Unit 4",
    city: "Orem",
    state: "UT",
    postalCode: "84057",
    country: "US",
  },
  shippingRateName: "Standard shipping",
  shippingService: "standard",
  fulfillmentStatus: "unfulfilled",
  labelUrl: null,
  items,
  ...extra,
});

const tee = (n: number): PrintableItem => ({
  productName: "Pocket Tee",
  variantLabel: "Sage / L",
  sku: `PT-SAG-L-${n}`,
  quantity: 2,
});

describe("renderPackingSlips", () => {
  it("marks an express order EXPRESS and leaves a standard order unmarked", async () => {
    const pdf = (await renderPackingSlips(
      [
        order(1500, [tee(1)], { shippingService: "express", shippingRateName: "Express shipping" }),
        order(1501, [tee(2)]),
      ],
      options(),
    ))!;
    const texts = await pageTexts(pdf);
    expect(texts[1]).toContain("EXPRESS");
    expect(texts[1]).toContain("Express shipping");
    expect(texts[2]).not.toContain("EXPRESS");
  });

  it("shows a variant that is on two order lines once, with the quantities added up", async () => {
    const bandana: PrintableItem = {
      productName: "Alpine Deer Dog Bandana",
      variantLabel: "Alpine Deer / One size",
      sku: "ADDB-ALP-One size",
      quantity: 1,
    };
    const pdf = (await renderPackingSlips([order(1500, [bandana, { ...bandana, quantity: 2 }])], options()))!;
    const slip = (await pageTexts(pdf))[1];
    expect(slip.match(/Alpine Deer Dog Bandana/g)).toHaveLength(1);
    expect(slip.match(/SKU ADDB-ALP/g)).toHaveLength(1);
    expect(slip).toContain("3");
  });

  it("renders a pick list page then one slip page per order", async () => {
    const pdf = (await renderPackingSlips([order(1496, [tee(1)]), order(1497, [tee(2)])], options()))!;
    const texts = await pageTexts(pdf);
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain("Pick list");
    expect(texts[0]).toContain("MM-1496");
    expect(texts[0]).toContain("MM-1497");
    expect(texts[1]).toContain("Order MM-1496");
    expect(texts[2]).toContain("Order MM-1497");
  });

  it("puts the expected content on a slip and no prices", async () => {
    const pdf = (await renderPackingSlips([order(1496, [tee(1)])], options()))!;
    const slip = (await pageTexts(pdf))[1];
    for (const expected of [
      "MonMon",
      "Packing slip",
      "Placed Oct 1, 2026",
      "Ship to",
      "Jane Buyer",
      "123 Fake St",
      "Unit 4",
      "Orem, UT, 84057",
      "Shipping method: Standard shipping",
      "Pocket Tee",
      "Sage / L",
      "PT-SAG-L-1",
      "Thank you for your order from MonMon!",
      "Returns: see our returns policy at https://shop.example/policies/returns",
    ]) {
      expect(slip).toContain(expected);
    }
    expect(slip).not.toMatch(/\$|total|subtotal|price/i);
  });

  it("uses letter size by default and 4x6 when asked", async () => {
    const letter = (await renderPackingSlips([order(1, [tee(1)])], options()))!;
    expect(new Set((await pageSizes(letter)).map(String))).toEqual(new Set(["612,792"]));
    const small = (await renderPackingSlips([order(1, [tee(1)])], options("4x6")))!;
    expect(new Set((await pageSizes(small)).map(String))).toEqual(new Set(["288,432"]));
  });

  it("skips canceled orders and returns null when nothing is left", async () => {
    const pdf = (await renderPackingSlips(
      [order(1, [tee(1)]), order(2, [tee(2)], { fulfillmentStatus: "canceled" })],
      options(),
    ))!;
    const texts = await pageTexts(pdf);
    expect(texts).toHaveLength(2);
    expect(texts.join("\n")).not.toContain("MM-2");
    expect(await renderPackingSlips([order(2, [tee(2)], { fulfillmentStatus: "canceled" })], options())).toBeNull();
    expect(await renderPackingSlips([], options())).toBeNull();
  });

  it("paginates an order with many items and repeats the footer only on the last page", async () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ ...tee(i), sku: `SKU-${i}` }));
    for (const size of ["letter", "4x6"] as const) {
      const pdf = (await renderPackingSlips([order(9, items)], options(size)))!;
      const texts = await pageTexts(pdf);
      const slipPages = texts.filter((t) => t.includes("MM-9") && t.includes("Packing slip"));
      expect(slipPages.length).toBeGreaterThan(1);
      expect(slipPages.at(-1)).toContain("Thank you for your order");
      expect(slipPages[0]).not.toContain("Thank you for your order");
      expect(texts.join("\n")).toContain("SKU-39");
    }
  });

  it("wraps very long product names instead of overflowing", async () => {
    const long = "Extra Long Product Name ".repeat(12) + "Unbreakable" + "X".repeat(80);
    const pdf = (await renderPackingSlips(
      [order(1, [{ productName: long, variantLabel: "Black / M", sku: "LONG", quantity: 1 }])],
      options("4x6"),
    ))!;
    const texts = await pageTexts(pdf);
    expect(texts.join("\n")).toContain("Unbreakable");
    expect((await pageSizes(pdf)).every(([w]) => w === 288)).toBe(true);
  });

  it("does not throw on characters the standard fonts cannot encode", async () => {
    const pdf = await renderPackingSlips(
      [order(1, [{ productName: "Tee \u{1F600} 漢字", variantLabel: "Black / M", sku: "E", quantity: 1 }], {
        shippingAddress: { name: "Zoë Łukasz", line1: "1 Main", city: "Orem", state: "UT", postalCode: "84057", country: "US" },
      })],
      options(),
    );
    expect(pdf).not.toBeNull();
  });

  it("handles an order with no shipping address", async () => {
    const pdf = await renderPackingSlips([order(1, [tee(1)], { shippingAddress: null })], options());
    expect(pdf).not.toBeNull();
  });
});
