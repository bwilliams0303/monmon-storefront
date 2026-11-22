import { describe, expect, it } from "vitest";
import {
  findVariant,
  imagesForColor,
  isColorSoldOut,
  isCombinationAvailable,
  listColors,
  listSizes,
  resolveSelection,
  selectionQuery,
} from "./selection";
import type { CatalogImage, CatalogVariant } from "./types";

function variant(
  id: number,
  color: string,
  size: string,
  available: number,
): CatalogVariant {
  return { id, sku: `SKU-${id}`, color, size, priceCents: 2800, compareAtCents: null, available };
}

const variants = [
  variant(1, "Black", "S", 5),
  variant(2, "Black", "M", 0),
  variant(3, "White", "S", 2),
  variant(4, "White", "M", 3),
];

function image(id: number, variantId: number | null): CatalogImage {
  return {
    id,
    variantId,
    alt: `img ${id}`,
    url400: "a",
    url800: "b",
    url1600: "c",
    width: 1600,
    height: 2000,
    videoUrl: null,
  };
}

describe("options", () => {
  it("lists colors and sizes in variant order without duplicates", () => {
    expect(listColors(variants)).toEqual(["Black", "White"]);
    expect(listSizes(variants)).toEqual(["S", "M"]);
  });

  it("finds variants and reports availability", () => {
    expect(findVariant(variants, "White", "M")?.id).toBe(4);
    expect(findVariant(variants, "White", undefined)).toBeNull();
    expect(findVariant(variants, "Red", "M")).toBeNull();
    expect(isCombinationAvailable(variants, "Black", "M")).toBe(false);
    expect(isCombinationAvailable(variants, "Black", "S")).toBe(true);
    expect(isCombinationAvailable(variants, "Black", "XL")).toBe(false);
  });

  it("detects a fully sold-out color", () => {
    const soldOut = [variant(1, "Black", "S", 0), variant(2, "Black", "M", 0)];
    expect(isColorSoldOut(soldOut, "Black")).toBe(true);
    expect(isColorSoldOut(variants, "Black")).toBe(false);
  });
});

describe("resolveSelection", () => {
  it("honors a valid color and size (case-insensitive)", () => {
    const result = resolveSelection(variants, { color: "white", size: "m" });
    expect(result).toMatchObject({ color: "White", size: "M" });
    expect(result.variant?.id).toBe(4);
  });

  it("falls back to the first color with stock for unknown colors", () => {
    expect(resolveSelection(variants, { color: "Neon" }).color).toBe("Black");
    const blackSoldOut = [
      variant(1, "Black", "S", 0),
      variant(2, "White", "S", 1),
    ];
    expect(resolveSelection(blackSoldOut, {}).color).toBe("White");
  });

  it("uses the first color when everything is sold out", () => {
    const none = [variant(1, "Black", "S", 0), variant(2, "White", "S", 0)];
    expect(resolveSelection(none, {}).color).toBe("Black");
  });

  it("drops unknown sizes and leaves the variant unresolved", () => {
    const result = resolveSelection(variants, { color: "Black", size: "XXL" });
    expect(result.size).toBeUndefined();
    expect(result.variant).toBeNull();
  });

  it("auto-selects the size of a single-size product", () => {
    const single = [variant(1, "Black", "One Size", 3)];
    const result = resolveSelection(single, {});
    expect(result.size).toBe("One Size");
    expect(result.variant?.id).toBe(1);
  });

  it("handles products with no variants", () => {
    expect(resolveSelection([], { color: "Black" })).toEqual({
      color: undefined,
      size: undefined,
      variant: null,
    });
  });
});

describe("imagesForColor", () => {
  const images = [image(1, null), image(2, 1), image(3, 3), image(4, 4)];

  it("includes product-wide images and images of the color's variants", () => {
    expect(imagesForColor(images, variants, "Black").map((i) => i.id)).toEqual([1, 2]);
    expect(imagesForColor(images, variants, "White").map((i) => i.id)).toEqual([1, 3, 4]);
  });

  it("returns everything when no color is selected", () => {
    expect(imagesForColor(images, variants, undefined)).toHaveLength(4);
  });

  it("falls back to all images when the color has none", () => {
    const onlyBlack = [image(2, 1)];
    expect(imagesForColor(onlyBlack, variants, "White").map((i) => i.id)).toEqual([2]);
  });
});

describe("selectionQuery", () => {
  it("builds an encoded query string", () => {
    expect(selectionQuery({ color: "Heather Gray", size: "M" })).toBe(
      "?color=Heather+Gray&size=M",
    );
    expect(selectionQuery({ color: "Black" })).toBe("?color=Black");
    expect(selectionQuery({})).toBe("");
  });
});
