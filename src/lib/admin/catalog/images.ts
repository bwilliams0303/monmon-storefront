import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { images, variants, type Db } from "@/lib/db";
import type { Executor } from "./db-utils";
import { moveItem } from "./parse";

/**
 * The variant id the storefront should use for "this photo is for <color>":
 * the first active variant of that color. "" means all colors (null). Returns
 * `undefined` when the color doesn't exist on the product.
 */
export async function colorToVariantId(
  db: Executor,
  productId: number,
  color: string,
): Promise<number | null | undefined> {
  if (color === "") return null;
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .where(
      and(
        eq(variants.productId, productId),
        eq(variants.color, color),
        eq(variants.active, true),
      ),
    )
    .orderBy(asc(variants.position), asc(variants.id))
    .limit(1);
  return row?.id;
}

/** Saves a photo's description and color. Returns false if the photo or color doesn't exist. */
export async function updateImageDetails(
  db: Db,
  imageId: number,
  details: { alt: string; color: string },
): Promise<{ ok: true; productId: number } | { ok: false; message: string }> {
  const [image] = await db.select().from(images).where(eq(images.id, imageId));
  if (!image) return { ok: false, message: "That photo no longer exists." };

  const variantId = await colorToVariantId(db, image.productId, details.color);
  if (variantId === undefined) {
    return { ok: false, message: "That color isn't one of this product's colors." };
  }
  await db.update(images).set({ alt: details.alt, variantId }).where(eq(images.id, imageId));
  return { ok: true, productId: image.productId };
}

/** Moves a photo one place earlier (-1) or later (+1) in the gallery; positions are renumbered 0..n. */
export async function moveImage(
  db: Db,
  imageId: number,
  direction: -1 | 1,
): Promise<{ ok: true; productId: number } | { ok: false; message: string }> {
  const [image] = await db.select().from(images).where(eq(images.id, imageId));
  if (!image) return { ok: false, message: "That photo no longer exists." };

  await db.transaction(async (tx) => {
    const gallery = await tx
      .select({ id: images.id })
      .from(images)
      .where(eq(images.productId, image.productId))
      .orderBy(asc(images.position), asc(images.id));
    const index = gallery.findIndex((g) => g.id === imageId);
    const reordered = moveItem(gallery, index, direction);
    for (const [position, { id }] of reordered.entries()) {
      await tx.update(images).set({ position }).where(eq(images.id, id));
    }
  });
  return { ok: true, productId: image.productId };
}
