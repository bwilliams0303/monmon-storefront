import "server-only";
import { and, asc, desc, eq, getTableColumns, gt, ilike, inArray, ne, sql, sum } from "drizzle-orm";
import type { z } from "zod";
import { availableUnits } from "@/lib/catalog/availability";
import { slugSchema } from "@/lib/catalog/schemas";
import {
  collections,
  images,
  orderItems,
  productCollections,
  products,
  stockHolds,
  variants,
  type Db,
} from "@/lib/db";
import { deleteProductImage } from "@/lib/images";
import { isUniqueViolation, type Executor } from "./db-utils";
import { fail, ok, slugify, type ActionState, type productSchema } from "./parse";

export type ProductInput = z.output<typeof productSchema>;

export type ProductListRow = {
  id: number;
  name: string;
  slug: string;
  status: "draft" | "active" | "archived";
  variantCount: number;
  available: number;
  thumbnail: { url: string; alt: string } | null;
};

/** Escapes % and _ so a search for "50%" is literal. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Products for the list page, newest edit first. `q` searches names. */
export async function listProducts(
  db: Db,
  options: { q?: string; status?: ProductListRow["status"] } = {},
): Promise<ProductListRow[]> {
  const q = options.q?.trim();
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      status: products.status,
    })
    .from(products)
    .where(
      and(
        q ? ilike(products.name, likePattern(q)) : undefined,
        options.status ? eq(products.status, options.status) : undefined,
      ),
    )
    .orderBy(desc(products.updatedAt), desc(products.id))
    .limit(500);
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const [variantRows, imageRows] = await Promise.all([
    variantsWithHolds(db, ids),
    db
      .select({ productId: images.productId, url: images.url400, alt: images.alt })
      .from(images)
      .where(inArray(images.productId, ids))
      .orderBy(asc(images.position), asc(images.id)),
  ]);

  return rows.map((row) => {
    const active = variantRows.filter((v) => v.productId === row.id && v.active);
    const image = imageRows.find((i) => i.productId === row.id);
    return {
      ...row,
      variantCount: active.length,
      available: active.reduce((sum, v) => sum + v.available, 0),
      thumbnail: image ? { url: image.url, alt: image.alt } : null,
    };
  });
}

export type AdminVariant = {
  id: number;
  productId: number;
  sku: string;
  size: string;
  color: string;
  priceCents: number;
  /** Admin only. One folded unit in ounces and inches; null for items made before these existed. */
  weightOz: number | null;
  lengthIn: number | null;
  widthIn: number | null;
  heightIn: number | null;
  position: number;
  active: boolean;
  /** Units on the shelf. */
  onHand: number;
  /** Units reserved by active, unexpired checkout holds. */
  onHold: number;
  /** What a shopper can buy right now. */
  available: number;
};

/** Variants (active and inactive) with on hand / on hold / available. Ordered for display. */
export async function variantsWithHolds(
  db: Executor,
  productIds: readonly number[],
): Promise<AdminVariant[]> {
  if (productIds.length === 0) return [];
  const rows = await db
    .select({
      ...getTableColumns(variants),
      held: sum(stockHolds.quantity).mapWith(Number),
    })
    .from(variants)
    .leftJoin(
      stockHolds,
      and(
        eq(stockHolds.variantId, variants.id),
        eq(stockHolds.status, "active"),
        gt(stockHolds.expiresAt, sql`now()`),
      ),
    )
    .where(inArray(variants.productId, [...productIds]))
    .groupBy(variants.id)
    .orderBy(asc(variants.position), asc(variants.id));

  return rows.map((row) => {
    const onHold = row.held ?? 0;
    return {
      id: row.id,
      productId: row.productId,
      sku: row.sku,
      size: row.size,
      color: row.color,
      priceCents: row.priceCents,
      weightOz: row.weightOz,
      lengthIn: row.lengthIn,
      widthIn: row.widthIn,
      heightIn: row.heightIn,
      position: row.position,
      active: row.active,
      onHand: row.stock,
      onHold,
      available: availableUnits(row.stock, onHold),
    };
  });
}

export type AdminProductDetail = {
  product: typeof products.$inferSelect;
  variants: AdminVariant[];
  images: (typeof images.$inferSelect)[];
  collections: { id: number; name: string; selected: boolean }[];
  /** True once any order contains one of this product's variants. */
  hasOrders: boolean;
};

export async function getProductForAdmin(
  db: Db,
  id: number,
): Promise<AdminProductDetail | null> {
  const [product] = await db.select().from(products).where(eq(products.id, id));
  if (!product) return null;

  const [variantRows, imageRows, collectionRows, memberships] = await Promise.all([
    variantsWithHolds(db, [id]),
    db
      .select()
      .from(images)
      .where(eq(images.productId, id))
      .orderBy(asc(images.position), asc(images.id)),
    db
      .select({ id: collections.id, name: collections.name })
      .from(collections)
      .orderBy(asc(collections.name)),
    db
      .select({ collectionId: productCollections.collectionId })
      .from(productCollections)
      .where(eq(productCollections.productId, id)),
  ]);

  return {
    product,
    variants: variantRows,
    images: imageRows,
    collections: collectionRows.map((c) => ({
      ...c,
      selected: memberships.some((m) => m.collectionId === c.id),
    })),
    hasOrders: await productHasOrders(db, id),
  };
}

export async function productHasOrders(db: Executor, productId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .where(eq(variants.productId, productId))
    .limit(1);
  return Boolean(row);
}

/** First free slug starting from `base`: "tee", then "tee-2", "tee-3"... */
async function suggestSlug(db: Executor, base: string): Promise<string> {
  for (let n = 2; n < 50; n++) {
    const candidate = `${base}-${n}`;
    const [row] = await db.select({ id: products.id }).from(products).where(eq(products.slug, candidate));
    if (!row) return candidate;
  }
  return `${base}-${Date.now()}`;
}

type ResolvedSlug = { ok: true; slug: string } | { ok: false; state: ActionState };

/** Uses the typed slug, or makes one from the name; checks the format and that nobody else has it. */
export async function resolveProductSlug(
  db: Executor,
  input: { name: string; slug: string },
  exceptId?: number,
): Promise<ResolvedSlug> {
  const slug = input.slug || slugify(input.name);
  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) {
    return {
      ok: false,
      state: fail("Please fix the highlighted fields.", {
        slug: "Use only letters, numbers and dashes in the web address.",
      }),
    };
  }
  const [taken] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.slug, slug), exceptId ? ne(products.id, exceptId) : undefined));
  if (taken) {
    const suggestion = await suggestSlug(db, slug);
    return {
      ok: false,
      state: fail("Please fix the highlighted fields.", {
        slug: `Another product already uses this web address. Try "${suggestion}".`,
      }),
    };
  }
  return { ok: true, slug };
}

const slugTakenState = fail("Please fix the highlighted fields.", {
  slug: "Another product already uses this web address.",
});

/** Replaces a product's collection memberships; new ones go to the end of their collection. */
export async function setProductCollections(
  tx: Executor,
  productId: number,
  collectionIds: readonly number[],
): Promise<void> {
  const wanted = [...new Set(collectionIds)];
  const existing = await tx
    .select({ collectionId: productCollections.collectionId })
    .from(productCollections)
    .where(eq(productCollections.productId, productId));
  const have = new Set(existing.map((e) => e.collectionId));

  const toRemove = [...have].filter((id) => !wanted.includes(id));
  if (toRemove.length > 0) {
    await tx
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.productId, productId),
          inArray(productCollections.collectionId, toRemove),
        ),
      );
  }

  const toAdd = wanted.filter((id) => !have.has(id));
  if (toAdd.length > 0) {
    // Ignore ids that are not real collections (stale form, tampering).
    const real = await tx
      .select({ id: collections.id })
      .from(collections)
      .where(inArray(collections.id, toAdd));
    for (const { id: collectionId } of real) {
      await tx.insert(productCollections).values({
        productId,
        collectionId,
        position: sql`(select coalesce(max(${productCollections.position}) + 1, 0) from ${productCollections} where ${productCollections.collectionId} = ${collectionId})`,
      });
    }
  }
}

export type CreateProductResult =
  | { ok: true; id: number; slug: string }
  | { ok: false; state: ActionState };

/** Creates a product. New products always start as drafts (add sizes before going live). */
export async function createProduct(
  db: Db,
  input: ProductInput,
): Promise<CreateProductResult> {
  const resolved = await resolveProductSlug(db, input);
  if (!resolved.ok) return resolved;

  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(products)
        .values({
          name: input.name,
          slug: resolved.slug,
          description: input.description,
          status: "draft",
          stripeTaxCode: input.stripeTaxCode,
        })
        .returning({ id: products.id });
      await setProductCollections(tx, row.id, input.collectionIds);
      return row.id;
    });
    return { ok: true, id, slug: resolved.slug };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, state: slugTakenState };
    throw error;
  }
}

export type UpdateProductResult =
  | { ok: true; slug: string; previousSlug: string; state: ActionState }
  | { ok: false; state: ActionState };

export async function updateProduct(
  db: Db,
  id: number,
  input: ProductInput,
): Promise<UpdateProductResult> {
  const [current] = await db.select().from(products).where(eq(products.id, id));
  if (!current) return { ok: false, state: fail("That product no longer exists.") };

  const resolved = await resolveProductSlug(db, input, id);
  if (!resolved.ok) return resolved;

  if (input.status === "active") {
    const [live] = await db
      .select({ id: variants.id })
      .from(variants)
      .where(and(eq(variants.productId, id), eq(variants.active, true)))
      .limit(1);
    if (!live) {
      return {
        ok: false,
        state: fail("Add at least one size and color before making this product live.", {
          status: "Add a size and color first.",
        }),
      };
    }
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(products)
        .set({
          name: input.name,
          slug: resolved.slug,
          description: input.description,
          status: input.status,
          stripeTaxCode: input.stripeTaxCode,
        })
        .where(eq(products.id, id));
      await setProductCollections(tx, id, input.collectionIds);
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, state: slugTakenState };
    throw error;
  }
  return {
    ok: true,
    slug: resolved.slug,
    previousSlug: current.slug,
    state: ok("Saved."),
  };
}

export type DeleteProductResult =
  | { ok: true; slug: string }
  | { ok: false; state: ActionState };

/**
 * Deletes a DRAFT product that no order has ever contained, together with its
 * photos. Anything else must be archived instead (order history keeps pointing at it).
 */
export async function deleteProduct(db: Db, id: number): Promise<DeleteProductResult> {
  const [product] = await db.select().from(products).where(eq(products.id, id));
  if (!product) return { ok: false, state: fail("That product no longer exists.") };
  if (product.status !== "draft") {
    return {
      ok: false,
      state: fail("Only drafts can be deleted. Set the status to Archived to hide this product."),
    };
  }
  if (await productHasOrders(db, id)) {
    return {
      ok: false,
      state: fail("This product has been ordered, so it can't be deleted. Archive it instead."),
    };
  }

  const imageRows = await db.select({ id: images.id }).from(images).where(eq(images.productId, id));
  for (const image of imageRows) await deleteProductImage(image.id);
  await db.delete(products).where(eq(products.id, id));
  return { ok: true, slug: product.slug };
}
