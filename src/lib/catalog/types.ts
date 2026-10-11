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
};

export type CatalogVariant = {
  id: number;
  sku: string;
  size: string;
  color: string;
  priceCents: number;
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
