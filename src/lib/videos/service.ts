import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import { VIDEO_UPLOAD_ABANDON_MS, MAX_VIDEO_SOURCE_BYTES } from "@/lib/videos/limits";
import { getDb, images, videoUploads } from "@/lib/db";
import { processImage } from "@/lib/images/process";
import { reportError } from "@/lib/monitoring";
import { mp4KeyFor, sourceKeyFor, tempPrefixFor, tokenFromSourceKey } from "./keys";
import {
  deleteObjects,
  deletePrefix,
  getObjectBytes,
  objectSize,
  presignedPutUrl,
  publicUrl,
  uploadVariants,
} from "@/lib/images/storage";
import { getTranscoder, type VideoTranscoder } from "./transcoder";

export type VideoUpload = typeof videoUploads.$inferSelect;

const GENERIC_FAILURE = "We couldn't convert that video. Try a different file, or a shorter clip.";
const ABANDONED = "The upload didn't finish. Please try again.";
const MISSING = "The upload didn't finish. Please try again.";
const TOO_BIG = "That video is too large. Try a shorter clip.";

/** Creates the upload row and the one-time URL the browser PUTs the file to. */
export async function startVideoUpload(input: {
  productId: number;
  variantId: number | null;
  alt: string;
  fileName: string;
  contentType: string;
}): Promise<{ uploadId: number; url: string }> {
  const token = randomUUID();
  const sourceKey = sourceKeyFor(token);
  const url = await presignedPutUrl(sourceKey, input.contentType);
  const [row] = await getDb()
    .insert(videoUploads)
    .values({
      productId: input.productId,
      variantId: input.variantId,
      alt: input.alt,
      fileName: input.fileName,
      sourceKey,
    })
    .returning({ id: videoUploads.id });
  return { uploadId: row.id, url };
}

async function markFailed(id: number, error: string, from?: VideoUpload["status"]) {
  await getDb()
    .update(videoUploads)
    .set({ status: "failed", error })
    .where(from ? and(eq(videoUploads.id, id), eq(videoUploads.status, from)) : eq(videoUploads.id, id));
}

function inputFor(row: VideoUpload) {
  const token = tokenFromSourceKey(row.sourceKey);
  if (!token) throw new Error(`Bad video source key: ${row.sourceKey}`);
  return { productId: row.productId, token, sourceKey: row.sourceKey };
}

export type FinishResult =
  | { ok: true; productId: number }
  | { ok: false; message: string; productId?: number };

/**
 * The browser says the file is uploaded: confirm it is really there and a sane size, then start the
 * conversion. Only the call that moves the row from "uploading" to "processing" starts a job.
 */
export async function finishVideoUpload(
  uploadId: number,
  transcoder: VideoTranscoder = getTranscoder(),
  maxBytes: number = MAX_VIDEO_SOURCE_BYTES,
): Promise<FinishResult> {
  const db = getDb();
  const [claimed] = await db
    .update(videoUploads)
    .set({ status: "processing" })
    .where(and(eq(videoUploads.id, uploadId), eq(videoUploads.status, "uploading")))
    .returning();
  if (!claimed) {
    const [existing] = await db.select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    if (existing) return { ok: true, productId: existing.productId }; // a repeat call: already going
    return { ok: false, message: "That upload no longer exists." };
  }

  const size = await objectSize(claimed.sourceKey);
  if (size === undefined || size === 0) {
    await markFailed(claimed.id, MISSING);
    return { ok: false, message: MISSING, productId: claimed.productId };
  }
  if (size > maxBytes) {
    await deleteObjects([claimed.sourceKey]).catch(() => {});
    await markFailed(claimed.id, TOO_BIG);
    return { ok: false, message: TOO_BIG, productId: claimed.productId };
  }

  try {
    const jobId = await transcoder.start(inputFor(claimed));
    await db.update(videoUploads).set({ jobId }).where(eq(videoUploads.id, claimed.id));
  } catch (error) {
    reportError(error, { label: "Video conversion could not start" });
    await markFailed(claimed.id, GENERIC_FAILURE);
    return { ok: false, message: GENERIC_FAILURE, productId: claimed.productId };
  }
  return { ok: true, productId: claimed.productId };
}

/**
 * Turns a finished conversion into a gallery item. The row is locked for the duration, so two
 * polls racing each other can never make two `images` rows: the second waits, then finds no row.
 * Returns true if this call created the image.
 */
async function finalize(
  uploadId: number,
  done: { mp4Key: string; coverKey: string },
): Promise<boolean> {
  let created = false;
  let uploadedKeys: string[] = [];
  try {
    await getDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(videoUploads)
        .where(eq(videoUploads.id, uploadId))
        .for("update");
      if (!row || row.status !== "processing") return;

      const processed = await processImage(await getObjectBytes(done.coverKey));
      const uploaded = await uploadVariants(row.productId, processed);
      uploadedKeys = uploaded.keys;
      const largest = processed.bySize[1600];
      await tx.insert(images).values({
        productId: row.productId,
        variantId: row.variantId,
        alt: row.alt,
        url400: uploaded.url400,
        url800: uploaded.url800,
        url1600: uploaded.url1600,
        width: largest.width,
        height: largest.height,
        videoUrl: publicUrl(done.mp4Key),
        position: sql`(select coalesce(max(${images.position}) + 1, 0) from ${images} where ${images.productId} = ${row.productId})`,
      });
      await tx.delete(videoUploads).where(eq(videoUploads.id, uploadId));
      created = true;
    });
  } catch (error) {
    await deleteObjects(uploadedKeys).catch(() => {});
    throw error;
  }
  return created;
}

export type CheckResult = { productId: number; changed: boolean };

/**
 * Looks at every unfinished video of a product: abandons stale uploads, asks the transcoder about
 * processing ones, and adds finished ones to the gallery. `changed` means the page should reload
 * its data.
 */
export async function checkVideoUploads(
  productId: number,
  transcoder?: VideoTranscoder,
): Promise<CheckResult> {
  const db = getDb();
  let changed = false;

  // An upload that never got its file to S3 (closed tab, lost connection) is stuck on "uploading".
  const abandoned = await db
    .update(videoUploads)
    .set({ status: "failed", error: ABANDONED })
    .where(
      and(
        eq(videoUploads.productId, productId),
        eq(videoUploads.status, "uploading"),
        lt(videoUploads.createdAt, new Date(Date.now() - VIDEO_UPLOAD_ABANDON_MS)),
      ),
    )
    .returning({ id: videoUploads.id });
  if (abandoned.length > 0) changed = true;

  // A row claimed for conversion whose job never got an id (the server stopped between the two
  // writes in finishVideoUpload) would otherwise say "processing" forever.
  const neverStarted = await db
    .update(videoUploads)
    .set({ status: "failed", error: GENERIC_FAILURE })
    .where(
      and(
        eq(videoUploads.productId, productId),
        eq(videoUploads.status, "processing"),
        isNull(videoUploads.jobId),
        lt(videoUploads.createdAt, new Date(Date.now() - VIDEO_UPLOAD_ABANDON_MS)),
      ),
    )
    .returning({ id: videoUploads.id });
  if (neverStarted.length > 0) changed = true;

  const processing = await db
    .select()
    .from(videoUploads)
    .where(and(eq(videoUploads.productId, productId), eq(videoUploads.status, "processing")))
    .orderBy(asc(videoUploads.id));

  for (const row of processing) {
    if (!row.jobId) continue; // just claimed; its conversion is being started
    try {
      const input = inputFor(row);
      const status = await (transcoder ?? getTranscoder()).check(row.jobId, input);
      if (status.state === "pending") continue;
      if (status.state === "failed") {
        await markFailed(row.id, status.reason, "processing");
        changed = true;
        continue;
      }
      if (await finalize(row.id, status)) {
        await deletePrefix(tempPrefixFor(input.token)).catch(() => {});
        changed = true;
      } else {
        changed = true; // another poll finished it first
      }
    } catch (error) {
      reportError(error, { label: "Video finish failed" });
      await deleteObjects([mp4KeyFor(row.productId, tokenFromSourceKey(row.sourceKey) ?? "")]).catch(
        () => {},
      );
      await markFailed(row.id, GENERIC_FAILURE, "processing");
      changed = true;
    }
  }
  return { productId, changed };
}

/** A product's videos that are not in the gallery yet, oldest first (for the admin page). */
export async function listVideoUploads(productId: number): Promise<VideoUpload[]> {
  return getDb()
    .select()
    .from(videoUploads)
    .where(eq(videoUploads.productId, productId))
    .orderBy(asc(videoUploads.id));
}

/** Removes a failed or stuck upload and every file it left in S3. */
export async function removeVideoUpload(uploadId: number): Promise<number | undefined> {
  const db = getDb();
  const [row] = await db.delete(videoUploads).where(eq(videoUploads.id, uploadId)).returning();
  if (!row) return undefined;
  const token = tokenFromSourceKey(row.sourceKey);
  if (token) {
    await deletePrefix(tempPrefixFor(token)).catch(() => {});
    await deleteObjects([mp4KeyFor(row.productId, token)]).catch(() => {});
  }
  return row.productId;
}
