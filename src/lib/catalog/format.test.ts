import { describe, expect, it } from "vitest";
import { STORE_CONFIG } from "@/lib/store-config";
import { centsToDecimal, formatPrice, formatPriceShort, metaDescription, priceLabel } from "./format";

describe("formatPrice", () => {
  it("formats cents as USD", () => {
    expect(formatPrice(2800)).toBe("$28.00");
    expect(formatPrice(5)).toBe("$0.05");
    expect(formatPrice(123456)).toBe("$1,234.56");
  });
});

describe("centsToDecimal", () => {
  it("returns a plain decimal string", () => {
    expect(centsToDecimal(2800)).toBe("28.00");
    expect(centsToDecimal(1999)).toBe("19.99");
  });
});

describe("priceLabel", () => {
  it("shows the price when all variants match", () => {
    expect(priceLabel([2800, 2800, 2800])).toBe("$28.00");
  });

  it('shows "From" the lowest price when prices differ', () => {
    expect(priceLabel([3200, 2800, 3000])).toBe("From $28.00");
  });

  it("returns null with no prices", () => {
    expect(priceLabel([])).toBeNull();
  });
});

describe("metaDescription", () => {
  it("collapses whitespace and keeps short text", () => {
    expect(metaDescription("  Soft   tee\nfor you ")).toBe("Soft tee for you");
  });

  it("truncates long text on a word boundary", () => {
    const result = metaDescription("word ".repeat(100), 40);
    expect(result.length).toBeLessThanOrEqual(40);
    expect(result.endsWith("…")).toBe(true);
    expect(result).not.toMatch(/wor…$/);
  });
});

describe("formatPriceShort", () => {
  it("drops whole-dollar cents and keeps the rest", () => {
    expect(formatPriceShort(6800)).toBe("$68");
    expect(formatPriceShort(2850)).toBe("$28.50");
    expect(formatPriceShort(15000)).toBe("$150");
    expect(priceLabel([6800, 7200], formatPriceShort)).toBe("From $68");
  });
});

describe("free shipping threshold text", () => {
  it("formatPriceShort matches the old formatPrice().replace expression", () => {
    const cents = STORE_CONFIG.freeShippingThresholdCents;
    expect(formatPriceShort(cents)).toBe(formatPrice(cents).replace(/\.00$/, ""));
  });
});
