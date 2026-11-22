import "server-only";
import { images } from "@/lib/db/schema";
import type { CatalogImage } from "./types";

/** The image columns every storefront read selects, so each row maps to a CatalogImage the same way. */
export const imageColumns = {
  id: images.id,
  productId: images.productId,
  variantId: images.variantId,
  alt: images.alt,
  url400: images.url400,
  url800: images.url800,
  url1600: images.url1600,
  width: images.width,
  height: images.height,
  videoUrl: images.videoUrl,
};

/** An image row (from `imageColumns`) as a CatalogImage, without the product id. */
export function toImage(row: CatalogImage & { productId: number }): CatalogImage {
  return {
    id: row.id,
    variantId: row.variantId,
    alt: row.alt,
    url400: row.url400,
    url800: row.url800,
    url1600: row.url1600,
    width: row.width,
    height: row.height,
    videoUrl: row.videoUrl,
  };
}
