import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getVariantAvailability, type Queryable } from "@/lib/catalog/availability";
import { imagesForColor } from "@/lib/catalog/selection";
import type { CatalogImage, CatalogVariant } from "@/lib/catalog/types";
import { collections, getDb, images, productCollections, products, variants } from "@/lib/db";
import {
  BANDANA_CUT_SLUG,
  eligibleQuantity,
  freeBandanaIndex,
  roleFromCutSlugs,
  earnsFreeBandana,
  type BandanaRole,
  type RuleLine,
} from "./free-bandana";
import type { CartLine } from "./cookie";

/** What each product is for the offer (set, bandana or other), from the cuts it belongs to. */
export async function getProductRoles(
  productIds: readonly number[],
  db: Queryable = getDb(),
): Promise<Map<number, BandanaRole>> {
  const ids = [...new Set(productIds)];
  const roles = new Map<number, BandanaRole>(ids.map((id) => [id, "other"]));
  if (ids.length === 0) return roles;
  const rows = await db
    .select({ productId: productCollections.productId, slug: collections.slug })
    .from(productCollections)
    .innerJoin(collections, eq(collections.id, productCollections.collectionId))
    .where(and(inArray(productCollections.productId, ids), eq(collections.kind, "cut")));
  const slugs = new Map<number, string[]>();
  for (const row of rows) slugs.set(row.productId, [...(slugs.get(row.productId) ?? []), row.slug]);
  for (const [productId, cuts] of slugs) roles.set(productId, roleFromCutSlugs(cuts));
  return roles;
}

/** The same, by variant id. A variant that doesn't exist is "other". */
export async function getVariantRoles(
  variantIds: readonly number[],
  db: Queryable = getDb(),
): Promise<Map<number, BandanaRole>> {
  const ids = [...new Set(variantIds)];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: variants.id, productId: variants.productId })
    .from(variants)
    .where(inArray(variants.id, ids));
  const byProduct = await getProductRoles(
    rows.map((row) => row.productId),
    db,
  );
  const roles = new Map<number, BandanaRole>(ids.map((id) => [id, "other"]));
  for (const row of rows) roles.set(row.id, byProduct.get(row.productId) ?? "other");
  return roles;
}

export type CartFreeBandana = {
  /** Two or more full sets are in the cart. */
  qualifies: boolean;
  /** The variant whose one unit is free right now, or null. */
  freeVariantId: number | null;
  /** The cart holds a bandana of any kind. */
  hasBandana: boolean;
};

/**
 * Where the cart stands on the offer, from the database only (never from the browser). A lighter
 * read than the cart page's: the cart actions use it to remember whether a bandana was free.
 */
export async function getCartFreeBandana(
  cart: readonly CartLine[],
  db: Queryable = getDb(),
): Promise<CartFreeBandana> {
  if (cart.length === 0) return { qualifies: false, freeVariantId: null, hasBandana: false };
  const rows = await db
    .select({ id: variants.id, productId: variants.productId, priceCents: variants.priceCents })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(
      and(
        inArray(
          variants.id,
          cart.map((line) => line.variantId),
        ),
        eq(variants.active, true),
        eq(products.status, "active"),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const [roles, availability] = await Promise.all([
    getProductRoles(
      rows.map((row) => row.productId),
      db,
    ),
    getVariantAvailability(
      rows.map((row) => row.id),
      db,
    ),
  ]);
  const present = cart.filter((line) => byId.has(line.variantId));
  const ruleLines: RuleLine[] = present.map((line) => {
    const row = byId.get(line.variantId)!;
    return {
      role: roles.get(row.productId) ?? "other",
      unitPriceCents: row.priceCents,
      quantity: eligibleQuantity(line.quantity, availability.get(row.id) ?? 0),
    };
  });
  const free = freeBandanaIndex(ruleLines);
  return {
    qualifies: earnsFreeBandana(ruleLines),
    freeVariantId: free === null ? null : present[free].variantId,
    hasBandana: ruleLines.some((line) => line.role === "bandana"),
  };
}

export type BandanaOption = {
  variantId: number;
  productName: string;
  /** The print: the variant's color, e.g. "Alpine Deer". */
  print: string;
  priceCents: number;
  compareAtCents: number | null;
  image: CatalogImage | null;
};

/** One in-stock bandana per print, for the cart's "choose your print" buttons. Empty when none is in stock. */
export async function getBandanaOptions(db: Queryable = getDb()): Promise<BandanaOption[]> {
  const rows = await db
    .select({
      id: variants.id,
      productId: variants.productId,
      color: variants.color,
      priceCents: variants.priceCents,
      compareAtCents: variants.compareAtCents,
      productName: products.name,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productCollections, eq(productCollections.productId, products.id))
    .innerJoin(collections, eq(collections.id, productCollections.collectionId))
    .where(
      and(
        eq(collections.slug, BANDANA_CUT_SLUG),
        eq(collections.kind, "cut"),
        eq(variants.active, true),
        eq(products.status, "active"),
      ),
    )
    .orderBy(asc(products.id), asc(variants.position), asc(variants.id));
  if (rows.length === 0) return [];

  const availability = await getVariantAvailability(
    rows.map((row) => row.id),
    db,
  );
  const inStock = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    if ((availability.get(row.id) ?? 0) > 0 && !inStock.has(row.productId)) inStock.set(row.productId, row);
  }
  if (inStock.size === 0) return [];

  const productIds = [...inStock.keys()];
  const [imageRows, siblingRows] = await Promise.all([
    db
      .select({
        id: images.id,
        productId: images.productId,
        variantId: images.variantId,
        alt: images.alt,
        url400: images.url400,
        url800: images.url800,
        url1600: images.url1600,
        width: images.width,
        height: images.height,
      })
      .from(images)
      .where(inArray(images.productId, productIds))
      .orderBy(asc(images.position), asc(images.id)),
    db
      .select({ id: variants.id, productId: variants.productId, color: variants.color })
      .from(variants)
      .where(inArray(variants.productId, productIds)),
  ]);

  return [...inStock.values()].map((row) => {
    const own: CatalogImage[] = imageRows
      .filter((image) => image.productId === row.productId)
      .map((image) => ({
        id: image.id,
        variantId: image.variantId,
        alt: image.alt,
        url400: image.url400,
        url800: image.url800,
        url1600: image.url1600,
        width: image.width,
        height: image.height,
      }));
    // imagesForColor only reads id and color of the variants it is given.
    const siblings = siblingRows
      .filter((v) => v.productId === row.productId)
      .map((v) => ({ id: v.id, color: v.color }) as CatalogVariant);
    return {
      variantId: row.id,
      productName: row.productName,
      print: row.color,
      priceCents: row.priceCents,
      compareAtCents: row.compareAtCents,
      image: imagesForColor(own, siblings, row.color)[0] ?? null,
    };
  });
}
