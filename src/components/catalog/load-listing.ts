import { getListingDetails, getShopTaxonomy } from "@/lib/catalog/queries";
import type { ProductCardData } from "@/lib/catalog/types";
import { toListingProducts } from "./listing";

/** Adds descriptions, sizes and print/audience membership to cards, for the listing pages. */
export async function loadListing(cards: ProductCardData[]) {
  const [taxonomy, details] = await Promise.all([
    getShopTaxonomy(),
    getListingDetails(cards.map((c) => c.id)),
  ]);
  return { taxonomy, products: toListingProducts(cards, details, taxonomy) };
}
