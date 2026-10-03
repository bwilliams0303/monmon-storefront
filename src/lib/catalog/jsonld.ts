import { centsToDecimal } from "./format";

type JsonLdVariant = {
  sku: string;
  size: string;
  color: string;
  priceCents: number;
  available: number;
};

type ProductJsonLdInput = {
  name: string;
  description: string;
  /** Canonical product URL (absolute). */
  url: string;
  /** Absolute image URLs. */
  images: string[];
  variants: JsonLdVariant[];
};

const IN_STOCK = "https://schema.org/InStock";
const OUT_OF_STOCK = "https://schema.org/OutOfStock";

/**
 * schema.org Product with an AggregateOffer whose `offers` list one Offer per
 * variant (USD price, availability, sku).
 */
export function buildProductJsonLd(input: ProductJsonLdInput) {
  const offers = input.variants.map((v) => ({
    "@type": "Offer",
    sku: v.sku,
    name: `${input.name} - ${v.color} / ${v.size}`,
    url: `${input.url}?${new URLSearchParams({ color: v.color, size: v.size })}`,
    price: centsToDecimal(v.priceCents),
    priceCurrency: "USD",
    availability: v.available > 0 ? IN_STOCK : OUT_OF_STOCK,
  }));
  const prices = input.variants.map((v) => v.priceCents);

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    url: input.url,
    ...(input.images.length > 0 ? { image: input.images } : {}),
    ...(input.variants.length === 1 ? { sku: input.variants[0].sku } : {}),
    ...(input.variants.length > 0
      ? {
          offers: {
            "@type": "AggregateOffer",
            priceCurrency: "USD",
            lowPrice: centsToDecimal(Math.min(...prices)),
            highPrice: centsToDecimal(Math.max(...prices)),
            offerCount: input.variants.length,
            availability: input.variants.some((v) => v.available > 0)
              ? IN_STOCK
              : OUT_OF_STOCK,
            offers,
          },
        }
      : {}),
  };
}

/** Serializes JSON-LD for a <script> tag; escapes `<` so content can't close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
