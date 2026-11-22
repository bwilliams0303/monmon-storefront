import "server-only";
import { randomUUID } from "node:crypto";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/lib/env";
import type { ProcessedImage, VariantWidth } from "./process";

const CACHE_CONTROL = "public, max-age=31536000, immutable";

let cached: S3Client | undefined;

function client(): S3Client {
  if (cached) return cached;
  const { AWS_REGION, S3_ENDPOINT } = env();
  // S3_ENDPOINT is for the local emulator only; emulators need path-style URLs.
  cached = new S3Client(
    S3_ENDPOINT
      ? { region: AWS_REGION, endpoint: S3_ENDPOINT, forcePathStyle: true }
      : { region: AWS_REGION },
  );
  return cached;
}

/** The shared S3 client (also used by src/lib/videos). */
export function s3Client(): S3Client {
  return client();
}

/** Test helper: drops the cached client so the next call re-reads env. */
export function resetS3Client(): void {
  cached = undefined;
}

export function imageKey(
  productId: number,
  id: string,
  width: number,
): string {
  return `products/${productId}/${id}-${width}.webp`;
}

function cdnPrefix(): string {
  return `${env().IMAGES_CDN_URL.replace(/\/+$/, "")}/`;
}

/** Public (CDN) URL for an object key. */
export function publicUrl(key: string): string {
  return `${cdnPrefix()}${key}`;
}

/** Inverse of `publicUrl`: the object key behind a stored URL. */
export function keyFromUrl(url: string): string {
  const prefix = cdnPrefix();
  if (!url.startsWith(prefix)) {
    throw new Error(`URL is not under IMAGES_CDN_URL: ${url}`);
  }
  return url.slice(prefix.length);
}

export type UploadedImage = {
  url400: string;
  url800: string;
  url1600: string;
  /** Distinct object keys written (for cleanup). */
  keys: string[];
};

/**
 * Uploads each distinct variant once and returns the URL for each size column.
 * If any upload fails, the ones already written are removed before rethrowing.
 */
export async function uploadVariants(
  productId: number,
  processed: ProcessedImage,
): Promise<UploadedImage> {
  const id = randomUUID();
  const bucket = env().IMAGES_BUCKET;
  const keys = processed.variants.map((v) => imageKey(productId, id, v.width));

  try {
    await Promise.all(
      processed.variants.map((variant, i) =>
        client().send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: keys[i],
            Body: variant.data,
            ContentType: "image/webp",
            CacheControl: CACHE_CONTROL,
          }),
        ),
      ),
    );
  } catch (error) {
    await deleteObjects(keys).catch(() => {});
    throw error;
  }

  const urlFor = (size: VariantWidth) =>
    publicUrl(imageKey(productId, id, processed.bySize[size].width));
  return {
    url400: urlFor(400),
    url800: urlFor(800),
    url1600: urlFor(1600),
    keys,
  };
}

/** Deletes objects by key. Missing keys are not an error (S3 semantics). */
export async function deleteObjects(keys: string[]): Promise<void> {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return;
  const result = await client().send(
    new DeleteObjectsCommand({
      Bucket: env().IMAGES_BUCKET,
      Delete: { Objects: unique.map((Key) => ({ Key })), Quiet: true },
    }),
  );
  if (result.Errors?.length) {
    const failed = result.Errors.map((e) => `${e.Key}: ${e.Message}`).join("; ");
    throw new Error(`Failed to delete image objects: ${failed}`);
  }
}

/** Deletes the objects behind an image's stored URLs. */
export async function deleteImageObjects(urls: string[]): Promise<void> {
  await deleteObjects(urls.map(keyFromUrl));
}

// ---- Product videos (src/lib/videos): the originals, covers and MP4s are plain objects too ----

/** How long a browser has to START the upload after the admin picks the file. */
export const PRESIGN_EXPIRES_SECONDS = 15 * 60;

/** A URL the browser can PUT one video to. Content-Type is signed, so only that type is accepted. */
export function presignedPutUrl(key: string, contentType: string): Promise<string> {
  return getSignedUrl(
    client(),
    new PutObjectCommand({ Bucket: env().IMAGES_BUCKET, Key: key, ContentType: contentType }),
    // signableHeaders: without it the presigner leaves Content-Type out of the signature, and the
    // browser could then upload any type to the address.
    { expiresIn: PRESIGN_EXPIRES_SECONDS, signableHeaders: new Set(["content-type"]) },
  );
}

/** Size in bytes of an object, or undefined if it doesn't exist. */
export async function objectSize(key: string): Promise<number | undefined> {
  try {
    const head = await client().send(
      new HeadObjectCommand({ Bucket: env().IMAGES_BUCKET, Key: key }),
    );
    return head.ContentLength ?? 0;
  } catch (error) {
    const name = (error as { name?: string }).name;
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    // S3 answers 403 for a missing key when the caller can't list the bucket; infra/videos.ts allows
    // listing, so 404 is expected, but a 403 here still means "not there" for our own uploads path.
    if (name === "NotFound" || name === "NoSuchKey" || status === 404 || status === 403) return undefined;
    throw error;
  }
}

export async function getObjectBytes(key: string): Promise<Buffer> {
  const out = await client().send(new GetObjectCommand({ Bucket: env().IMAGES_BUCKET, Key: key }));
  if (!out.Body) throw new Error(`Empty object: ${key}`);
  return Buffer.from(await out.Body.transformToByteArray());
}

export async function putObjectBytes(
  key: string,
  body: Buffer,
  contentType: string,
  cacheControl?: string,
) {
  await client().send(
    new PutObjectCommand({
      Bucket: env().IMAGES_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: cacheControl,
    }),
  );
}

export async function listKeys(prefix: string): Promise<string[]> {
  const out = await client().send(
    new ListObjectsV2Command({ Bucket: env().IMAGES_BUCKET, Prefix: prefix }),
  );
  return (out.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : []));
}

/** Deletes every object under a prefix (one upload's temporary files). */
export async function deletePrefix(prefix: string): Promise<void> {
  const keys = await listKeys(prefix);
  if (keys.length === 0) return;
  await client().send(
    new DeleteObjectsCommand({
      Bucket: env().IMAGES_BUCKET,
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }),
  );
}
