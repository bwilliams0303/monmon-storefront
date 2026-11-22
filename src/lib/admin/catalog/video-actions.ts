"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, products } from "@/lib/db";
import { guard } from "@/lib/forms/guard";
import {
  checkVideoUploads,
  finishVideoUpload,
  removeVideoUpload,
  startVideoUpload,
} from "@/lib/videos/service";
import { refreshProduct } from "./action-utils";
import { colorToVariantId } from "./images";
import { fail, idSchema, imageAltSchema, ok, zodFailure, type ActionState } from "./parse";
import {
  MAX_VIDEO_SOURCE_BYTES,
  VIDEO_CONTENT_TYPES,
  VIDEO_FORMAT_HELP,
  videoTooLargeMessage,
} from "@/lib/videos/limits";

/** Server actions can only be called with plain data; the video itself goes straight to S3. */
export type StartVideoResult = ActionState & { uploadId?: number; url?: string };
export type CheckVideosResult = ActionState & { changed?: boolean };

const startSchema = z.object({
  productId: idSchema,
  alt: imageAltSchema,
  color: z.string().trim().max(40),
  fileName: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
  contentType: z.string().trim().max(100),
});

/**
 * Step 1 of a video upload: checks the file's name, type and size, records the upload and hands the
 * browser a short-lived address to send the file to directly (it can't pass through this server: a
 * request body over about 4.5 MB is refused on Lambda).
 */
export async function startVideoUploadAction(input: unknown): Promise<StartVideoResult> {
  await requireAdmin();

  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return zodFailure(parsed.error);
  const { productId, color, fileName, size, contentType, alt } = parsed.data;

  const label = `"${fileName}"`;
  if (!(VIDEO_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    return fail(`${label} isn't a video we can use. ${VIDEO_FORMAT_HELP}`);
  }
  if (size > MAX_VIDEO_SOURCE_BYTES) return fail(videoTooLargeMessage(fileName));

  return guard(async () => {
    const db = getDb();
    const [product] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId));
    if (!product) return fail("That product no longer exists.");

    const variantId = await colorToVariantId(db, productId, color);
    if (variantId === undefined) return fail("That color isn't one of this product's colors.");

    const { uploadId, url } = await startVideoUpload({
      productId,
      variantId,
      alt,
      fileName,
      contentType,
    });
    return { ...ok("Ready to upload."), uploadId, url };
  }, { label: "Admin action failed" });
}

/** Step 2: the browser finished sending the file. Checks it arrived and starts the conversion. */
export async function finishVideoUploadAction(uploadId: unknown): Promise<ActionState> {
  await requireAdmin();
  const id = idSchema.safeParse(uploadId);
  if (!id.success) return fail("That upload no longer exists.");

  return guard(async () => {
    const result = await finishVideoUpload(id.data);
    if (result.productId) await refreshProduct(result.productId);
    return result.ok ? ok("Processing video.") : fail(result.message);
  }, { label: "Admin action failed" });
}

/** Step 3, repeated by the admin page while a video is processing: adds finished videos to the gallery. */
export async function checkVideoUploadsAction(productId: unknown): Promise<CheckVideosResult> {
  await requireAdmin();
  const id = idSchema.safeParse(productId);
  if (!id.success) return fail("That product no longer exists.");

  return guard(async () => {
    const result = await checkVideoUploads(id.data);
    if (result.changed) await refreshProduct(id.data);
    return { ...ok(""), changed: result.changed };
  }, { label: "Admin action failed" });
}

/** Removes a failed or stuck video upload. */
export async function removeVideoUploadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const id = idSchema.safeParse(formData.get("uploadId"));
  if (!id.success) return fail("That upload was already removed.");

  return guard(async () => {
    const productId = await removeVideoUpload(id.data);
    if (productId === undefined) return fail("That upload was already removed.");
    await refreshProduct(productId);
    return ok("Removed.");
  }, { label: "Admin action failed" });
}
