import "server-only";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  collections,
  getDb,
  images,
  productCollections,
  products,
  variants,
} from "@/lib/db";
import { getVariantAvailability, type Queryable } from "./availability";
import { lowestPoint } from "./price";
import { AUDIENCES, orderPrints } from "./shop";
import type {
  CatalogImage,
  CatalogVariant,
  CollectionSummary,
  PrintSlide,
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
        compareAtCents: variants.compareAtCents,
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
      lowest: lowestPoint(own),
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
        compareAtCents: variants.compareAtCents,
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
 * Which print and audience collections each active product is in. Prints are the collections whose
 * kind is "print" (managed in the admin); audiences are the fixed list in src/lib/catalog/shop.ts.
 * Audiences that don't exist yet are left out of `collections`.
 */
export async function getShopTaxonomy(db: Queryable = getDb()): Promise<ShopTaxonomy> {
  const audienceSlugs: readonly string[] = AUDIENCES.map((a) => a.slug);
  const isShopCollection = or(eq(collections.kind, "print"), inArray(collections.slug, [...audienceSlugs]));

  const [collectionRows, memberRows] = await Promise.all([
    db
      .select({
        id: collections.id,
        slug: collections.slug,
        name: collections.name,
        description: collections.description,
        kind: collections.kind,
      })
      .from(collections)
      .where(isShopCollection)
      .orderBy(asc(collections.id)),
    db
      .select({ productId: productCollections.productId, slug: collections.slug, kind: collections.kind })
      .from(productCollections)
      .innerJoin(collections, eq(collections.id, productCollections.collectionId))
      .innerJoin(products, eq(products.id, productCollections.productId))
      .where(and(isShopCollection, eq(products.status, "active")))
      .orderBy(asc(productCollections.position), asc(products.id)),
  ]);

  const productPrints = new Map<number, string[]>();
  const productAudiences = new Map<number, string[]>();
  for (const row of memberRows) {
    // A collection that is an audience slug is always an audience, whatever its kind says.
    const target = audienceSlugs.includes(row.slug) ? productAudiences : productPrints;
    target.set(row.productId, [...(target.get(row.productId) ?? []), row.slug]);
  }
  return {
    collections: new Map(
      collectionRows.map((c) => [c.slug, { id: c.id, slug: c.slug, name: c.name, description: c.description }]),
    ),
    printSlugs: orderPrints(collectionRows)
      .filter((c) => c.kind === "print" && !audienceSlugs.includes(c.slug))
      .map((c) => c.slug),
    productPrints,
    productAudiences,
  };
}

/** Every collection slug a product is in (used to pick its size chart). */
export async function getProductCollectionSlugs(productId: number, db: Queryable = getDb()): Promise<string[]> {
  const rows = await db
    .select({ slug: collections.slug })
    .from(productCollections)
    .innerJoin(collections, eq(collections.id, productCollections.collectionId))
    .where(eq(productCollections.productId, productId));
  return rows.map((r) => r.slug);
}

/** Carousel limits (see PrintSummary.slides). */
export const PRINT_SLIDES_PER_AUDIENCE = 4;
export const PRINT_SLIDES_PER_PRINT = 16;

/**
 * The prints for the home page, oldest first: each with its lowest price, the
 * first product photo, and which audiences it comes in. Prints without active products are skipped.
 */
export async function getPrintSummaries(db: Queryable = getDb()): Promise<PrintSummary[]> {
  const taxonomy = await getShopTaxonomy(db);
  const summaries: PrintSummary[] = [];

  // One read of the photos of every product that is in a print, by position, so each product's
  // first photo comes before any product's second. Taxonomy only holds active products.
  const printProductIds = [...taxonomy.productPrints].filter(([, prints]) => prints.length > 0).map(([id]) => id);
  const photoRows =
    printProductIds.length === 0
      ? []
      : await db
          .select(imageColumns)
          .from(images)
          .where(inArray(images.productId, printProductIds))
          .orderBy(asc(images.position), asc(images.productId), asc(images.id));

  for (const slug of taxonomy.printSlugs) {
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
    // Dog products (bandanas) cost far less than the pajamas, so they would make every print look cheap.
    const from = lowestPoint(
      cards.flatMap((c) =>
        taxonomy.productAudiences.get(c.id)?.includes("dog") || !c.lowest ? [] : [c.lowest],
      ),
    );
    const audiences = AUDIENCES.filter((a) =>
      productIds.some((id) => taxonomy.productAudiences.get(id)?.includes(a.slug)),
    ).map((a) => ({ slug: a.slug, label: a.label }));

    const printPhotos = photoRows.filter((r) => productIds.includes(r.productId));
    const slides: PrintSlide[] = [];
    for (const audience of audiences) {
      // This cut's own lowest price: only products in both the print and this cut (Dog included).
      const cutFrom = lowestPoint(
        cards.flatMap((c) => (taxonomy.productAudiences.get(c.id)?.includes(audience.slug) && c.lowest ? [c.lowest] : [])),
      );
      const urls = new Set<string>();
      for (const row of printPhotos) {
        if (urls.size >= PRINT_SLIDES_PER_AUDIENCE) break;
        if (!taxonomy.productAudiences.get(row.productId)?.includes(audience.slug) || urls.has(row.url800)) continue;
        urls.add(row.url800);
        slides.push({ audience, image: toImage(row), from: cutFrom });
      }
    }
    const image = cards.find((c) => c.image)?.image ?? null;
    if (slides.length === 0 && image) slides.push({ audience: null, image, from });

    summaries.push({
      slug,
      name: collection.name,
      description: collection.description,
      from,
      image,
      audiences,
      slides: slides.slice(0, PRINT_SLIDES_PER_PRINT),
    });
  }
  return summaries;
}

/** Extra facts a listing page needs about each product card. */
export type ListingDetails = {
  description: string;
  /** Sizes of the product's active variants, in the variants' own order, without repeats. */
  sizes: string[];
  createdAt: Date;
};

/** Description, active variant sizes and creation date for the given products, keyed by id. */
export async function getListingDetails(
  productIds: number[],
  db: Queryable = getDb(),
): Promise<Map<number, ListingDetails>> {
  const details = new Map<number, ListingDetails>();
  if (productIds.length === 0) return details;

  const [productRows, variantRows] = await Promise.all([
    db
      .select({
        id: products.id,
        description: products.description,
        createdAt: products.createdAt,
      })
      .from(products)
      .where(inArray(products.id, productIds)),
    db
      .select({ productId: variants.productId, size: variants.size })
      .from(variants)
      .where(and(inArray(variants.productId, productIds), eq(variants.active, true)))
      .orderBy(asc(variants.position), asc(variants.id)),
  ]);
  for (const row of productRows) {
    details.set(row.id, { description: row.description, sizes: [], createdAt: row.createdAt });
  }
  for (const v of variantRows) {
    const sizes = details.get(v.productId)?.sizes;
    if (sizes && !sizes.includes(v.size)) sizes.push(v.size);
  }
  return details;
}

/** Escapes LIKE wildcards so shoppers' text is matched literally. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Active products whose name or description contains `query` (case-insensitive), name matches
 * first, then newest. Text under 2 characters is ignored.
 */
export async function searchProducts(
  query: string,
  db: Queryable = getDb(),
): Promise<ProductCardData[]> {
  const text = query.trim();
  if (text.length < 2) return [];
  const pattern = `%${escapeLike(text)}%`;
  const rows = await db
    .select({ id: products.id, slug: products.slug, name: products.name })
    .from(products)
    .where(
      and(
        eq(products.status, "active"),
        or(ilike(products.name, pattern), ilike(products.description, pattern)),
      ),
    )
    .orderBy(
      sql`case when ${products.name} ilike ${pattern} then 0 else 1 end`,
      desc(products.createdAt),
      desc(products.id),
    )
    .limit(48);
  return toCards(rows, db);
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
