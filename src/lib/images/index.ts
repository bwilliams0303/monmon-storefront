import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, images } from "@/lib/db";
import { processImage } from "./process";
import { deleteImageObjects, deleteObjects, uploadVariants } from "./storage";

export { ImageValidationError } from "./process";

export type ProductImage = typeof images.$inferSelect;

const uploadSchema = z.object({
  productId: z.number().int().positive(),
  variantId: z.number().int().positive().optional(),
  alt: z.string().trim().max(300),
  data: z.instanceof(Buffer),
});

/**
 * Validates and resizes `data`, uploads the variants to S3 and records them in
 * `images` at the end of the product's gallery. Width/height are those of the
 * largest stored variant. If the insert fails the uploaded objects are removed.
 *
 * Throws `ImageValidationError` for bad input (not an image, too big, ...).
 */
export async function uploadProductImage(
  input: z.input<typeof uploadSchema>,
): Promise<ProductImage> {
  const { productId, variantId, alt, data } = uploadSchema.parse(input);

  const processed = await processImage(data);
  const uploaded = await uploadVariants(productId, processed);
  const largest = processed.bySize[1600];

  try {
    const [row] = await getDb()
      .insert(images)
      .values({
        productId,
        variantId,
        alt,
        url400: uploaded.url400,
        url800: uploaded.url800,
        url1600: uploaded.url1600,
        width: largest.width,
        height: largest.height,
        position: sql`(select coalesce(max(${images.position}) + 1, 0) from ${images} where ${images.productId} = ${productId})`,
      })
      .returning();
    return row;
  } catch (error) {
    await deleteObjects(uploaded.keys).catch(() => {});
    throw error;
  }
}

/** Deletes an image's S3 objects, then its row. Returns false if it doesn't exist. */
export async function deleteProductImage(imageId: number): Promise<boolean> {
  const id = z.number().int().positive().parse(imageId);
  const db = getDb();

  const [row] = await db.select().from(images).where(eq(images.id, id));
  if (!row) return false;

  await deleteImageObjects(
    [row.url400, row.url800, row.url1600, ...(row.videoUrl ? [row.videoUrl] : [])],
  );
  await db.delete(images).where(eq(images.id, id));
  return true;
}
