import { centsToDecimal } from "./format";

type JsonLdVariant = {
  sku: string;
  size: string;
  color: string;
  priceCents: number;
  available: number;
};

type JsonLdReview = {
  /** First name or "Verified buyer". */
  author: string;
  rating: number;
  title: string;
  body: string;
  createdAt: Date;
};

type ProductJsonLdInput = {
  name: string;
  description: string;
  /** Canonical product URL (absolute). */
  url: string;
  /** Absolute image URLs. */
  images: string[];
  variants: JsonLdVariant[];
  /** Approved reviews only. */
  reviews?: {
    count: number;
    average: number;
    /** The newest few; at most MAX_JSON_LD_REVIEWS are used. */
    items: JsonLdReview[];
  };
};

const MAX_JSON_LD_REVIEWS = 5;

const IN_STOCK = "https://schema.org/InStock";
const OUT_OF_STOCK = "https://schema.org/OutOfStock";

/**
 * schema.org Product with an AggregateOffer whose `offers` list one Offer per
 * variant (USD price, availability, sku), plus aggregateRating and up to 5
 * reviews when there is at least one approved review.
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
    ...(input.reviews && input.reviews.count > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: (Math.round(input.reviews.average * 10) / 10).toFixed(1),
            reviewCount: input.reviews.count,
            bestRating: 5,
            worstRating: 1,
          },
          ...(input.reviews.items.length > 0
            ? {
                review: input.reviews.items.slice(0, MAX_JSON_LD_REVIEWS).map((r) => ({
                  "@type": "Review",
                  author: { "@type": "Person", name: r.author },
                  datePublished: r.createdAt.toISOString().slice(0, 10),
                  ...(r.title ? { name: r.title } : {}),
                  reviewBody: r.body,
                  reviewRating: {
                    "@type": "Rating",
                    ratingValue: r.rating,
                    bestRating: 5,
                    worstRating: 1,
                  },
                })),
              }
            : {}),
        }
      : {}),
  };
}

/** Serializes JSON-LD for a <script> tag; escapes `<` so content can't close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
