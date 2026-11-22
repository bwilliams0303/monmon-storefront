import type { PricePoint } from "./price";

export type CatalogImage = {
  id: number;
  /** Set for color-specific images; null applies to every color. */
  variantId: number | null;
  alt: string;
  url400: string;
  url800: string;
  url1600: string;
  width: number;
  height: number;
  /** Set when this gallery item is a video (a silent MP4); the url fields are then its cover picture. */
  videoUrl: string | null;
};

export type CatalogVariant = {
  id: number;
  sku: string;
  size: string;
  color: string;
  priceCents: number;
  /** The crossed-out original price; null when not on sale. */
  compareAtCents: number | null;
  /** Units a shopper can buy right now (stock minus active holds, never below 0). */
  available: number;
};

export type ProductCardData = {
  id: number;
  slug: string;
  name: string;
  image: CatalogImage | null;
  /** Prices of active variants. */
  prices: number[];
  /** The cheapest active variant with its original price, or null when there are no variants. */
  lowest: PricePoint | null;
  soldOut: boolean;
};

export type ProductDetail = {
  id: number;
  slug: string;
  name: string;
  description: string;
  variants: CatalogVariant[];
  images: CatalogImage[];
};

export type CollectionSummary = {
  id: number;
  slug: string;
  name: string;
  description: string;
};

/** A print collection on the home page (src/lib/catalog/shop.ts). */
export type PrintSummary = {
  slug: string;
  name: string;
  description: string;
  /**
   * Lowest active variant price across the print's products (dog products left out, so a bandana
   * doesn't set the "From"), or null if none have prices.
   */
  from: PricePoint | null;
  image: CatalogImage | null;
  /** The audiences (Women, Men, Kids, Baby) this print comes in, in header order. */
  audiences: { slug: string; label: string }[];
  /**
   * The photos for the home page carousel: for each audience in header order, the photos of active
   * products that are in both this print and that audience. At most PRINT_SLIDES_PER_AUDIENCE per
   * audience and PRINT_SLIDES_PER_PRINT in all. A print whose products have photos but no audience
   * gets them with `audience: null`; a print with no photos has none.
   */
  slides: PrintSlide[];
};

export type PrintSlide = {
  audience: { slug: string; label: string } | null;
  image: CatalogImage;
  /**
   * The lowest price in this slide's cut, among active products in both the print and the cut (Dog
   * included, so the Dog slide shows the bandana price). A slide with no cut uses the print's `from`.
   */
  from: PricePoint | null;
  /** The product page of the product in the photo, e.g. "/products/pine-ornament-baby-set". */
  href: string;
};

/** Print and audience membership of active products, keyed by collection slug. */
export type ShopTaxonomy = {
  /** The print and audience collections that exist, by slug. */
  collections: Map<string, CollectionSummary>;
  /** Slugs of the collections whose kind is "print", oldest first (the order the shop shows them). */
  printSlugs: string[];
  /** productId -> print collection slugs */
  productPrints: Map<number, string[]>;
  /** productId -> audience collection slugs */
  productAudiences: Map<number, string[]>;
};
