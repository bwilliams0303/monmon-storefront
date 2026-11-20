// S3 for the Instagram copies, under the `social/` prefix of the images bucket. Separate from
// src/lib/images/storage.ts (which is "server-only" and reads env) because the sync Lambda runs outside
// Next.js; product storage is untouched. The web server's role and the Lambda's role may write only
// `social/*` for this (infra/storage.ts socialWritePath).
import { DeleteObjectsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { SocialStorage } from "./instagram-sync";

export type SocialConfig = {
  bucket: string;
  /** IMAGES_CDN_URL */
  cdnUrl: string;
  region?: string;
  /** Local S3 emulator only. */
  endpoint?: string;
};

export function createSocialStorage(config: SocialConfig): SocialStorage {
  const client = new S3Client(
    config.endpoint
      ? { region: config.region ?? "us-west-2", endpoint: config.endpoint, forcePathStyle: true }
      : { region: config.region },
  );
  const prefix = `${config.cdnUrl.replace(/\/+$/, "")}/`;
  return {
    async put(key, data) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: data,
          ContentType: "image/webp",
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
    },
    async remove(keys) {
      if (keys.length === 0) return;
      const result = await client.send(
        new DeleteObjectsCommand({
          Bucket: config.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      if (result.Errors?.length) throw new Error(`Could not delete ${result.Errors.length} Instagram picture files`);
    },
    publicUrl: (key) => `${prefix}${key}`,
  };
}
