import { describe, expect, it } from "vitest";
import { buildProductJsonLd, serializeJsonLd } from "./jsonld";

const base = {
  name: "Classic Tee",
  description: "Midweight cotton tee.",
  url: "https://example.com/products/classic-tee",
  images: ["https://example.com/a-1600.webp"],
};

describe("buildProductJsonLd on a sale item", () => {
  it("offers the price charged, never the original price", () => {
    // The page passes whole catalog variants, so the original price is present in the input.
    const variant = { sku: "PO-1", size: "M", color: "Pine", priceCents: 9180, compareAtCents: 10800, available: 2 };
    const jsonLd = buildProductJsonLd({ ...base, variants: [variant] });
    expect(jsonLd.offers).toMatchObject({ lowPrice: "91.80", highPrice: "91.80" });
    expect((jsonLd.offers as { offers: { price: string }[] }).offers[0].price).toBe("91.80");
    expect(serializeJsonLd(jsonLd)).not.toContain("108");
  });
});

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

describe("buildProductJsonLd reviews", () => {
  const variants = [{ sku: "A", size: "S", color: "Black", priceCents: 1000, available: 1 }];
  const item = (n: number) => ({
    author: n % 2 ? "Sam" : "Verified buyer",
    rating: 5,
    title: n === 2 ? "" : `Title ${n}`,
    body: `Body number ${n}`,
    createdAt: new Date("2026-09-30T12:00:00Z"),
  });

  it("omits aggregateRating and review with no approved reviews", () => {
    const none = buildProductJsonLd({ ...base, variants, reviews: { count: 0, average: 0, items: [] } });
    expect(none).not.toHaveProperty("aggregateRating");
    expect(none).not.toHaveProperty("review");
    expect(buildProductJsonLd({ ...base, variants })).not.toHaveProperty("aggregateRating");
  });

  it("adds aggregateRating with a one-decimal average and the full count", () => {
    const out = buildProductJsonLd({
      ...base,
      variants,
      reviews: { count: 12, average: 4.4583, items: [item(1)] },
    });
    expect(out.aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: "4.5",
      reviewCount: 12,
      bestRating: 5,
      worstRating: 1,
    });
  });

  it("lists at most 5 reviews and skips an empty title", () => {
    const out = buildProductJsonLd({
      ...base,
      variants,
      reviews: { count: 7, average: 5, items: [1, 2, 3, 4, 5, 6, 7].map(item) },
    });
    const list = out.review as Record<string, unknown>[];
    expect(list).toHaveLength(5);
    expect(list[0]).toMatchObject({
      "@type": "Review",
      author: { "@type": "Person", name: "Sam" },
      datePublished: "2026-09-30",
      name: "Title 1",
      reviewBody: "Body number 1",
      reviewRating: { "@type": "Rating", ratingValue: 5, bestRating: 5, worstRating: 1 },
    });
    expect(list[1]).not.toHaveProperty("name");
  });
});

describe("serializeJsonLd", () => {
  it("escapes < so content cannot close the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});
