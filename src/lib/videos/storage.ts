import "server-only";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/lib/env";
import { s3Client } from "@/lib/images/storage";

/** How long a browser has to START the upload after the admin picks the file. */
export const PRESIGN_EXPIRES_SECONDS = 15 * 60;

/** A URL the browser can PUT one video to. Content-Type is signed, so only that type is accepted. */
export function presignedPutUrl(key: string, contentType: string): Promise<string> {
  return getSignedUrl(
    s3Client(),
    new PutObjectCommand({ Bucket: env().IMAGES_BUCKET, Key: key, ContentType: contentType }),
    { expiresIn: PRESIGN_EXPIRES_SECONDS },
  );
}

/** Size in bytes of an object, or undefined if it doesn't exist. */
export async function objectSize(key: string): Promise<number | undefined> {
  try {
    const head = await s3Client().send(
      new HeadObjectCommand({ Bucket: env().IMAGES_BUCKET, Key: key }),
    );
    return head.ContentLength ?? 0;
  } catch (error) {
    const name = (error as { name?: string }).name;
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (name === "NotFound" || name === "NoSuchKey" || status === 404) return undefined;
    throw error;
  }
}

export async function getObjectBytes(key: string): Promise<Buffer> {
  const out = await s3Client().send(new GetObjectCommand({ Bucket: env().IMAGES_BUCKET, Key: key }));
  if (!out.Body) throw new Error(`Empty object: ${key}`);
  return Buffer.from(await out.Body.transformToByteArray());
}

export async function putObjectBytes(
  key: string,
  body: Buffer,
  contentType: string,
  cacheControl?: string,
) {
  await s3Client().send(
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
  const out = await s3Client().send(
    new ListObjectsV2Command({ Bucket: env().IMAGES_BUCKET, Prefix: prefix }),
  );
  return (out.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : []));
}

/** Deletes every object under a prefix (one upload's temporary files). */
export async function deletePrefix(prefix: string): Promise<void> {
  const keys = await listKeys(prefix);
  if (keys.length === 0) return;
  await s3Client().send(
    new DeleteObjectsCommand({
      Bucket: env().IMAGES_BUCKET,
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }),
  );
}
