import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { images, products, variants, type Db } from "@/lib/db";
import { isUniqueViolation, type Executor } from "./db-utils";
import { COMPARE_AT_MESSAGE, fail, ok, type ActionState, type variantSchema } from "./parse";

export type VariantInput = z.output<typeof variantSchema>;

const skuTaken = fail("Please fix the highlighted fields.", {
  sku: "Another item already uses this SKU. Every SKU must be different.",
});

/**
 * Keeps color-specific photos working: a photo tied to a color points at ONE variant of
 * that color, and the storefront only knows active variants. Re-aim each such photo at the
 * first active variant of its color (or leave it alone if the color has none left).
 */
export async function repointColorImages(db: Executor, productId: number): Promise<void> {
  const rows = await db
    .select({
      imageId: images.id,
      variantId: images.variantId,
      color: variants.color,
    })
    .from(images)
    .innerJoin(variants, eq(variants.id, images.variantId))
    .where(eq(images.productId, productId));
  if (rows.length === 0) return;

  const active = await db
    .select({ id: variants.id, color: variants.color })
    .from(variants)
    .where(and(eq(variants.productId, productId), eq(variants.active, true)))
    .orderBy(asc(variants.position), asc(variants.id));

  for (const row of rows) {
    const first = active.find((v) => v.color === row.color);
    if (first && first.id !== row.variantId) {
      await db.update(images).set({ variantId: first.id }).where(eq(images.id, row.imageId));
    }
  }
}

/** True when an active variant of this product already has this size and color. */
async function duplicateCombo(
  db: Executor,
  productId: number,
  size: string,
  color: string,
  exceptId?: number,
): Promise<boolean> {
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .where(
      and(
        eq(variants.productId, productId),
        eq(variants.active, true),
        sql`lower(${variants.size}) = ${size.toLowerCase()}`,
        sql`lower(${variants.color}) = ${color.toLowerCase()}`,
        exceptId ? ne(variants.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** The same rule as the form's, for callers that skip it; the database refuses it too. */
const badCompareAt = fail("Please fix the highlighted fields.", { compareAt: COMPARE_AT_MESSAGE });

function compareAtIsBad(input: VariantInput): boolean {
  return input.compareAt !== null && input.compareAt <= input.price;
}

const duplicateState = fail("That size and color is already listed for this product.", {
  size: "Already listed with this color.",
});

export async function addVariant(
  db: Db,
  productId: number,
  input: VariantInput,
): Promise<ActionState> {
  if (input.stock < 0) return fail("Stock can't be negative.", { stock: "Can't be negative." });
  if (compareAtIsBad(input)) return badCompareAt;
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId));
  if (!product) return fail("That product no longer exists.");
  if (await duplicateCombo(db, productId, input.size, input.color)) return duplicateState;

  try {
    await db.insert(variants).values({
      productId,
      sku: input.sku,
      size: input.size,
      color: input.color,
      priceCents: input.price,
      compareAtCents: input.compareAt,
      stock: input.stock,
      position: input.position,
    });
  } catch (error) {
    if (isUniqueViolation(error)) return skuTaken;
    throw error;
  }
  return ok(`Added ${input.color} / ${input.size}.`);
}

export async function updateVariant(
  db: Db,
  variantId: number,
  input: VariantInput,
): Promise<ActionState> {
  // Stock must never go below zero (the database refuses it too).
  if (input.stock < 0) return fail("Stock can't be negative.", { stock: "Can't be negative." });
  if (compareAtIsBad(input)) return badCompareAt;
  const [current] = await db.select().from(variants).where(eq(variants.id, variantId));
  if (!current) return fail("That item no longer exists.");
  if (current.active && (await duplicateCombo(db, current.productId, input.size, input.color, variantId))) {
    return duplicateState;
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(variants)
        .set({
          sku: input.sku,
          size: input.size,
          color: input.color,
          priceCents: input.price,
          compareAtCents: input.compareAt,
          // Untouched stock is left to whatever it is now (a sale may have happened).
          ...(input.stockWas === input.stock ? {} : { stock: input.stock }),
          position: input.position,
        })
        .where(eq(variants.id, variantId));
      await repointColorImages(tx, current.productId);
    });
  } catch (error) {
    if (isUniqueViolation(error)) return skuTaken;
    throw error;
  }
  return ok("Saved.");
}

/** Hides a variant from the storefront (or brings it back). Variants are never deleted: orders refer to them. */
export async function setVariantActive(
  db: Db,
  variantId: number,
  active: boolean,
): Promise<ActionState> {
  const [current] = await db.select().from(variants).where(eq(variants.id, variantId));
  if (!current) return fail("That item no longer exists.");
  if (current.active === active) return ok(active ? "Already available." : "Already hidden.");

  if (active && (await duplicateCombo(db, current.productId, current.size, current.color, variantId))) {
    return fail("Another item with the same size and color is already listed.");
  }

  if (!active) {
    const [product] = await db.select().from(products).where(eq(products.id, current.productId));
    const [other] = await db
      .select({ id: variants.id })
      .from(variants)
      .where(
        and(
          eq(variants.productId, current.productId),
          eq(variants.active, true),
          ne(variants.id, variantId),
        ),
      )
      .limit(1);
    if (product?.status === "active" && !other) {
      return fail(
        "This is the only size and color on a live product. Add another one first, or set the product to Draft.",
      );
    }
  }

  await db.transaction(async (tx) => {
    await tx.update(variants).set({ active }).where(eq(variants.id, variantId));
    await repointColorImages(tx, current.productId);
  });
  return ok(active ? "Back on sale." : "Hidden from the store.");
}
