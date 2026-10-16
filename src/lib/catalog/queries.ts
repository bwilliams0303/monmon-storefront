import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  collections,
  getDb,
  images,
  productCollections,
  products,
  variants,
} from "@/lib/db";
import { getVariantAvailability, type Queryable } from "./availability";
import { AUDIENCES, PRINT_SLUGS } from "./shop";
import type {
  CatalogImage,
  CatalogVariant,
  CollectionSummary,
  PrintSummary,
  ProductCardData,
  ProductDetail,
  ShopTaxonomy,
} from "./types";

// Storefront reads. Only active products and active variants are ever returned.
// Nothing here is cached: availability must be fresh on every request.

const imageColumns = {
  id: images.id,
  productId: images.productId,
  variantId: images.variantId,
  alt: images.alt,
  url400: images.url400,
  url800: images.url800,
  url1600: images.url1600,
  width: images.width,
  height: images.height,
};

function toImage(row: CatalogImage & { productId: number }): CatalogImage {
  return {
    id: row.id,
    variantId: row.variantId,
    alt: row.alt,
    url400: row.url400,
    url800: row.url800,
    url1600: row.url1600,
    width: row.width,
    height: row.height,
  };
}

type ProductRow = { id: number; slug: string; name: string };

/** Adds the first image, active variant prices and sold-out state to product rows. */
async function toCards(
  rows: ProductRow[],
  db: Queryable,
): Promise<ProductCardData[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [variantRows, imageRows] = await Promise.all([
    db
      .select({
        id: variants.id,
        productId: variants.productId,
        priceCents: variants.priceCents,
      })
      .from(variants)
      .where(and(inArray(variants.productId, ids), eq(variants.active, true))),
    db
      .select(imageColumns)
      .from(images)
      .where(inArray(images.productId, ids))
      .orderBy(asc(images.position), asc(images.id)),
  ]);
  const availability = await getVariantAvailability(
    variantRows.map((v) => v.id),
    db,
  );

  return rows.map((row) => {
    const own = variantRows.filter((v) => v.productId === row.id);
    const image = imageRows.find((i) => i.productId === row.id);
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      image: image ? toImage(image) : null,
      prices: own.map((v) => v.priceCents),
      soldOut: !own.some((v) => (availability.get(v.id) ?? 0) > 0),
    };
  });
}

/** All collections, for navigation. */
export async function getCollections(
  db: Queryable = getDb(),
): Promise<CollectionSummary[]> {
  return db
    .select({
      id: collections.id,
      slug: collections.slug,
      name: collections.name,
      description: collections.description,
    })
    .from(collections)
    .orderBy(asc(collections.name));
}

export async function getCollectionBySlug(
  slug: string,
  db: Queryable = getDb(),
): Promise<CollectionSummary | null> {
  const [row] = await db
    .select({
      id: collections.id,
      slug: collections.slug,
      name: collections.name,
      description: collections.description,
    })
    .from(collections)
    .where(eq(collections.slug, slug))
    .limit(1);
  return row ?? null;
}

/** Active products, newest first. `limit` is for the home page. */
export async function getActiveProducts(
  options: { limit?: number } = {},
  db: Queryable = getDb(),
): Promise<ProductCardData[]> {
  const query = db
    .select({ id: products.id, slug: products.slug, name: products.name })
    .from(products)
    .where(eq(products.status, "active"))
    .orderBy(desc(products.createdAt), desc(products.id));
  const rows = await (options.limit ? query.limit(options.limit) : query);
  return toCards(rows, db);
}

/** Active products in a collection, in the collection's order. */
export async function getProductsInCollection(
  collectionId: number,
  db: Queryable = getDb(),
): Promise<ProductCardData[]> {
  const rows = await db
    .select({ id: products.id, slug: products.slug, name: products.name })
    .from(productCollections)
    .innerJoin(products, eq(products.id, productCollections.productId))
    .where(
      and(
        eq(productCollections.collectionId, collectionId),
        eq(products.status, "active"),
      ),
    )
    .orderBy(asc(productCollections.position), asc(products.id));
  return toCards(rows, db);
}

/** An active product with its active variants (with availability) and images; null otherwise. */
export async function getProductBySlug(
  slug: string,
  db: Queryable = getDb(),
): Promise<ProductDetail | null> {
  const [product] = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
    })
    .from(products)
    .where(and(eq(products.slug, slug), eq(products.status, "active")))
    .limit(1);
  if (!product) return null;

  const [variantRows, imageRows] = await Promise.all([
    db
      .select({
        id: variants.id,
        sku: variants.sku,
        size: variants.size,
        color: variants.color,
        priceCents: variants.priceCents,
      })
      .from(variants)
      .where(and(eq(variants.productId, product.id), eq(variants.active, true)))
      .orderBy(asc(variants.position), asc(variants.id)),
    db
      .select(imageColumns)
      .from(images)
      .where(eq(images.productId, product.id))
      .orderBy(asc(images.position), asc(images.id)),
  ]);
  const availability = await getVariantAvailability(
    variantRows.map((v) => v.id),
    db,
  );

  const catalogVariants: CatalogVariant[] = variantRows.map((v) => ({
    ...v,
    available: availability.get(v.id) ?? 0,
  }));
  return {
    ...product,
    variants: catalogVariants,
    images: imageRows.map(toImage),
  };
}

/**
 * Which print and audience collections (src/lib/catalog/shop.ts) each active product is in.
 * Collections that don't exist yet are left out of `collections`.
 */
export async function getShopTaxonomy(db: Queryable = getDb()): Promise<ShopTaxonomy> {
  const printSlugs: readonly string[] = PRINT_SLUGS;
  const audienceSlugs: readonly string[] = AUDIENCES.map((a) => a.slug);
  const slugs = [...printSlugs, ...audienceSlugs];

  const [collectionRows, memberRows] = await Promise.all([
    db
      .select({
        id: collections.id,
        slug: collections.slug,
        name: collections.name,
        description: collections.description,
      })
      .from(collections)
      .where(inArray(collections.slug, slugs)),
    db
      .select({ productId: productCollections.productId, slug: collections.slug })
      .from(productCollections)
      .innerJoin(collections, eq(collections.id, productCollections.collectionId))
      .innerJoin(products, eq(products.id, productCollections.productId))
      .where(and(inArray(collections.slug, slugs), eq(products.status, "active")))
      .orderBy(asc(productCollections.position), asc(products.id)),
  ]);

  const productPrints = new Map<number, string[]>();
  const productAudiences = new Map<number, string[]>();
  for (const row of memberRows) {
    const target = printSlugs.includes(row.slug) ? productPrints : productAudiences;
    target.set(row.productId, [...(target.get(row.productId) ?? []), row.slug]);
  }
  return {
    collections: new Map(collectionRows.map((c) => [c.slug, c])),
    productPrints,
    productAudiences,
  };
}

/**
 * This season's prints for the home page, in PRINT_SLUGS order: each with its lowest price, the
 * first product photo, and which audiences it comes in. Prints without active products are skipped.
 */
export async function getPrintSummaries(db: Queryable = getDb()): Promise<PrintSummary[]> {
  const taxonomy = await getShopTaxonomy(db);
  const summaries: PrintSummary[] = [];

  for (const slug of PRINT_SLUGS) {
    const collection = taxonomy.collections.get(slug);
    if (!collection) continue;
    const productIds = [...taxonomy.productPrints]
      .filter(([, prints]) => prints.includes(slug))
      .map(([id]) => id);
    if (productIds.length === 0) continue;

    const rows = await db
      .select({ id: products.id, slug: products.slug, name: products.name })
      .from(products)
      .where(inArray(products.id, productIds));
    const cards = await toCards(rows, db);
    const prices = cards.flatMap((c) => c.prices);
    const audiences = AUDIENCES.filter((a) =>
      productIds.some((id) => taxonomy.productAudiences.get(id)?.includes(a.slug)),
    ).map((a) => ({ slug: a.slug, label: a.label }));

    summaries.push({
      slug,
      name: collection.name,
      description: collection.description,
      fromCents: prices.length > 0 ? Math.min(...prices) : null,
      image: cards.find((c) => c.image)?.image ?? null,
      audiences,
    });
  }
  return summaries;
}

/** Slugs and last-modified dates for the sitemap. */
export async function getSitemapEntries(db: Queryable = getDb()) {
  const [productRows, collectionRows] = await Promise.all([
    db
      .select({ slug: products.slug, updatedAt: products.updatedAt })
      .from(products)
      .where(eq(products.status, "active"))
      .orderBy(asc(products.id)),
    db
      .select({ slug: collections.slug, createdAt: collections.createdAt })
      .from(collections)
      .orderBy(asc(collections.id)),
  ]);
  return { products: productRows, collections: collectionRows };
}
