import { describe, expect, it } from "vitest";
import { buildProductJsonLd, serializeJsonLd } from "./jsonld";

const base = {
  name: "Classic Tee",
  description: "Midweight cotton tee.",
  url: "https://example.com/products/classic-tee",
  images: ["https://example.com/a-1600.webp"],
};

describe("buildProductJsonLd", () => {
  const jsonLd = buildProductJsonLd({
    ...base,
    variants: [
      { sku: "CT-BLA-S", size: "S", color: "Black", priceCents: 2800, available: 3 },
      { sku: "CT-BLA-XL", size: "XL", color: "Black", priceCents: 3000, available: 0 },
    ],
  });

  it("describes a schema.org Product", () => {
    expect(jsonLd["@context"]).toBe("https://schema.org");
    expect(jsonLd["@type"]).toBe("Product");
    expect(jsonLd.name).toBe("Classic Tee");
    expect(jsonLd.image).toEqual(base.images);
  });

  it("aggregates price range in USD and availability", () => {
    expect(jsonLd.offers).toMatchObject({
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: "28.00",
      highPrice: "30.00",
      offerCount: 2,
      availability: "https://schema.org/InStock",
    });
  });

  it("lists one offer per variant with sku and availability", () => {
    const offers = (jsonLd.offers as { offers: Record<string, unknown>[] }).offers;
    expect(offers[0]).toMatchObject({
      sku: "CT-BLA-S",
      price: "28.00",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      url: "https://example.com/products/classic-tee?color=Black&size=S",
    });
    expect(offers[1]).toMatchObject({
      sku: "CT-BLA-XL",
      availability: "https://schema.org/OutOfStock",
    });
  });

  it("is OutOfStock overall when nothing is available", () => {
    const soldOut = buildProductJsonLd({
      ...base,
      variants: [{ sku: "A", size: "S", color: "Black", priceCents: 1000, available: 0 }],
    });
    expect(soldOut.offers).toMatchObject({
      availability: "https://schema.org/OutOfStock",
    });
    // Single-variant products also expose the sku at the top level.
    expect(soldOut.sku).toBe("A");
  });

  it("omits empty optional fields", () => {
    const bare = buildProductJsonLd({
      ...base,
      description: "",
      images: [],
      variants: [],
    });
    expect(bare).not.toHaveProperty("description");
    expect(bare).not.toHaveProperty("image");
    expect(bare).not.toHaveProperty("offers");
  });
});

describe("serializeJsonLd", () => {
  it("escapes < so content cannot close the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});
