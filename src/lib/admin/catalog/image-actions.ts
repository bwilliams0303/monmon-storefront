"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, images, products } from "@/lib/db";
import { deleteProductImage, ImageValidationError, uploadProductImage } from "@/lib/images";
import { MAX_UPLOAD_FILE_BYTES, tooLargeMessage } from "./upload-limits";
import { guard, productSlugFor, revalidateCatalog } from "./action-utils";
import { colorToVariantId, moveImage, updateImageDetails } from "./images";
import {
  fail,
  formStrings,
  idSchema,
  imageDetailsSchema,
  ok,
  zodFailure,
  type ActionState,
} from "./parse";

const reload = fail("Something is off with this page. Please reload it.");

async function refreshProduct(productId: number) {
  const slug = await productSlugFor(productId);
  revalidateCatalog({
    adminPaths: ["/admin/products", `/admin/products/${productId}`],
    productSlugs: slug ? [slug] : [],
  });
}

const uploadSchema = z.object({
  productId: idSchema,
  alt: z.string().trim().max(300, "The description is too long."),
  color: z.string().trim().max(40),
});

const FORMAT_HELP = "Photos must be JPEG, PNG, WebP or AVIF.";

/**
 * Uploads ONE photo (the form sends one request per file so a big batch never hits
 * the request size limit, and shrinks it in the browser first). The file's size
 * (MAX_UPLOAD_FILE_BYTES, which fits the production Lambda body limit) and type are
 * checked here before it is read; the real content check (is it truly an image?)
 * happens in processImage.
 */
export async function uploadImageAction(formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const parsed = uploadSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a photo to upload.");
  const label = file.name ? `"${file.name}"` : "That file";
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    return fail(tooLargeMessage(file.name));
  }
  if (!file.type.startsWith("image/")) {
    return fail(`${label} isn't a photo. ${FORMAT_HELP}`);
  }

  const { productId, color } = parsed.data;
  const result = await guard(async () => {
    const db = getDb();
    const [product] = await db
      .select({ name: products.name })
      .from(products)
      .where(eq(products.id, productId));
    if (!product) return fail("That product no longer exists.");

    const variantId = await colorToVariantId(db, productId, color);
    if (variantId === undefined) return fail("That color isn't one of this product's colors.");

    try {
      await uploadProductImage({
        productId,
        variantId: variantId ?? undefined,
        alt: parsed.data.alt || product.name,
        data: Buffer.from(await file.arrayBuffer()),
      });
    } catch (error) {
      if (error instanceof ImageValidationError) {
        return fail(`Couldn't use ${label}: ${error.message}. ${FORMAT_HELP}`);
      }
      throw error;
    }
    await refreshProduct(productId);
    return ok(`Uploaded ${label}.`);
  });
  return result;
}

export async function updateImageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const imageId = idSchema.safeParse(formData.get("imageId"));
  if (!imageId.success) return reload;
  const parsed = imageDetailsSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  return guard(async () => {
    const result = await updateImageDetails(getDb(), imageId.data, parsed.data);
    if (!result.ok) return fail(result.message);
    await refreshProduct(result.productId);
    return ok("Saved.");
  });
}

const moveSchema = z.object({ imageId: idSchema, direction: z.enum(["up", "down"]) });

export async function moveImageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = moveSchema.safeParse(formStrings(formData));
  if (!parsed.success) return reload;

  return guard(async () => {
    const result = await moveImage(getDb(), parsed.data.imageId, parsed.data.direction === "up" ? -1 : 1);
    if (!result.ok) return fail(result.message);
    await refreshProduct(result.productId);
    return ok("Moved.");
  });
}

export async function deleteImageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const imageId = idSchema.safeParse(formData.get("imageId"));
  if (!imageId.success) return reload;

  return guard(async () => {
    const [image] = await getDb()
      .select({ productId: images.productId })
      .from(images)
      .where(eq(images.id, imageId.data));
    if (!image) return fail("That photo was already removed.");
    await deleteProductImage(imageId.data);
    await refreshProduct(image.productId);
    return ok("Photo deleted.");
  });
}
