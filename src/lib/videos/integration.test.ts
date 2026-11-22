import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, images, products, videoUploads } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { deleteProductImage } from "@/lib/images";
import { mp4KeyFor, tempPrefixFor, tokenFromSourceKey } from "./keys";
import { checkVideoUploads, finishVideoUpload, removeVideoUpload, startVideoUpload } from "./service";
import { deleteObjects, deletePrefix, listKeys, objectSize } from "@/lib/images/storage";
import type { VideoTranscoder } from "./types";

// Needs the S3 emulator and Postgres:
//   DATABASE_URL=... S3_ENDPOINT=http://localhost:9090 npm test
// With ffmpeg and ffprobe installed it converts a real clip that has an audio track and proves the
// stored MP4 has none; without them the source is passed through unchanged and only the plumbing is checked.
const s3Endpoint = process.env.S3_ENDPOINT;
const hasDb = Boolean(process.env.DATABASE_URL);
const run = promisify(execFile);

const defaults: Record<string, string> = {
  STRIPE_SECRET_KEY: "sk_test_dummy",
  STRIPE_WEBHOOK_SECRET: "whsec_dummy",
  AWS_REGION: "us-east-1",
  IMAGES_BUCKET: "monmon-images",
  IMAGES_CDN_URL: `${s3Endpoint}/${process.env.IMAGES_BUCKET ?? "monmon-images"}`,
  AWS_ACCESS_KEY_ID: "local",
  AWS_SECRET_ACCESS_KEY: "local",
  SES_FROM_EMAIL: "dummy@example.com",
  COGNITO_USER_POOL_ID: "dummy",
  COGNITO_CLIENT_ID: "dummy",
  COGNITO_DOMAIN: "dummy",
  ADMIN_EMAILS: "dummy@example.com",
  PASSWORD_RESET_SECRET: "test-password-reset-secret-0123456789",
  SHIPPO_API_TOKEN: "shippo_test_dummy",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
};

function findTool(name: string): string | undefined {
  return [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`].find((p) => existsSync(p));
}
const ffmpeg = findTool("ffmpeg");
const ffprobe = findTool("ffprobe");
const canConvert = Boolean(ffmpeg && ffprobe);

async function sourceVideo(dir: string): Promise<Buffer> {
  if (!canConvert) return Buffer.from("not really a video, passed through unchanged");
  const path = join(dir, "clip.mp4");
  // 3 seconds of picture AND a sine tone, to prove the tone is dropped.
  await run(ffmpeg!, [
    "-y", "-f", "lavfi", "-i", "testsrc=duration=3:size=640x360:rate=24",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
    "-c:v", "libx264", "-c:a", "aac", "-shortest", path,
  ]);
  return readFile(path);
}

async function streamsOf(url: string, dir: string): Promise<string[]> {
  const path = join(dir, "stored.mp4");
  const res = await fetch(url);
  await writeFile(path, Buffer.from(await res.arrayBuffer()));
  const { stdout } = await run(ffprobe!, ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", path]);
  return stdout.split("\n").map((l) => l.trim()).filter(Boolean);
}

const failing: VideoTranscoder = {
  start: async () => "job-x",
  check: async () => ({ state: "failed", reason: "We couldn't convert that video." }),
};
const waiting: VideoTranscoder = {
  start: async () => "job-y",
  check: async () => ({ state: "pending" }),
};

describe.skipIf(!s3Endpoint || !hasDb)("product videos (S3 emulator + Postgres)", () => {
  let productId: number;
  let dir: string;
  const tokens: string[] = [];

  async function upload(body: Buffer, contentType = "video/mp4", alt = "A video") {
    const { uploadId, url } = await startVideoUpload({
      productId,
      variantId: null,
      alt,
      fileName: "clip.mp4",
      contentType,
    });
    const [row] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    tokens.push(tokenFromSourceKey(row.sourceKey)!);
    const put = await fetch(url, { method: "PUT", headers: { "content-type": contentType }, body: new Uint8Array(body) });
    expect(put.status).toBe(200);
    return { uploadId, row };
  }

  beforeAll(async () => {
    for (const [key, value] of Object.entries(defaults)) process.env[key] ??= value;
    resetEnvCache();
    dir = await mkdtemp(join(tmpdir(), "monmon-video-test-"));
    const [product] = await getDb()
      .insert(products)
      .values({ slug: `test-${crypto.randomUUID()}`, name: "Video test" })
      .returning();
    productId = product.id;
  });

  afterAll(async () => {
    await getDb().delete(products).where(eq(products.id, productId));
    for (const token of tokens) {
      await deletePrefix(tempPrefixFor(token)).catch(() => {});
      await deleteObjects([mp4KeyFor(productId, token)]).catch(() => {});
    }
    await rm(dir, { recursive: true, force: true });
  });

  it("hands out a short-lived address with the content type signed (the emulator doesn't check signatures)", async () => {
    const { uploadId, url } = await startVideoUpload({ productId, variantId: null, alt: "", fileName: "a.mp4", contentType: "video/mp4" });
    const params = new URL(url).searchParams;
    expect(params.get("X-Amz-SignedHeaders")).toContain("content-type");
    expect(Number(params.get("X-Amz-Expires"))).toBeLessThanOrEqual(900);
    expect(new URL(url).pathname).toMatch(/\/uploads\/videos\/[0-9a-f-]{36}\/source$/);
    await removeVideoUpload(uploadId);
  });

  it("converts an upload into exactly one gallery video, even when polls race", async () => {
    const { uploadId, row } = await upload(await sourceVideo(dir), "video/mp4", "Twirl");
    expect(await finishVideoUpload(uploadId)).toMatchObject({ ok: true, productId });
    expect(await finishVideoUpload(uploadId)).toMatchObject({ ok: true }); // a repeat does not start a second job

    // Three polls at once: one finalizes, the others find nothing left to do.
    await Promise.all([1, 2, 3].map(() => checkVideoUploads(productId)));

    const rows = await getDb().select().from(images).where(eq(images.productId, productId));
    const videos = rows.filter((r) => r.videoUrl?.includes(tokenFromSourceKey(row.sourceKey)!));
    expect(videos).toHaveLength(1);
    const [video] = videos;
    expect(video).toMatchObject({ alt: "Twirl", variantId: null });
    expect(video.videoUrl).toBe(`${process.env.IMAGES_CDN_URL}/${mp4KeyFor(productId, tokenFromSourceKey(row.sourceKey)!)}`);

    // Cover pictures exist in the same three sizes as photos.
    for (const url of [video.url400, video.url800, video.url1600]) {
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/webp");
      expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).format).toBe("webp");
    }
    expect((await fetch(video.videoUrl!)).status).toBe(200);

    // The upload row and the temporary files are gone.
    expect(await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId))).toEqual([]);
    expect(await listKeys(tempPrefixFor(tokenFromSourceKey(row.sourceKey)!))).toEqual([]);

    if (canConvert) {
      // No audio track in the stored file, one video track.
      expect(await streamsOf(video.videoUrl!, dir)).toEqual(["video"]);
      expect(video.width).toBe(640);
      expect(video.height).toBe(360);
    }

    // Deleting the gallery item deletes the MP4 as well.
    expect(await deleteProductImage(video.id)).toBe(true);
    expect((await fetch(video.videoUrl!)).status).toBe(404);
    expect((await fetch(video.url400)).status).toBe(404);
  });

  it("marks a failed conversion with a plain reason, and Remove cleans everything up", async () => {
    const { uploadId, row } = await upload(Buffer.from("bytes"));
    await finishVideoUpload(uploadId, failing);
    expect(await checkVideoUploads(productId, failing)).toMatchObject({ changed: true });
    const [failed] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    expect(failed).toMatchObject({ status: "failed", error: "We couldn't convert that video." });
    expect(await objectSize(row.sourceKey)).toBeDefined();

    expect(await removeVideoUpload(uploadId)).toBe(productId);
    expect(await objectSize(row.sourceKey)).toBeUndefined();
    expect(await removeVideoUpload(uploadId)).toBeUndefined();
  });

  it("leaves a video that is still converting alone", async () => {
    const { uploadId } = await upload(Buffer.from("bytes"));
    await finishVideoUpload(uploadId, waiting);
    expect(await checkVideoUploads(productId, waiting)).toMatchObject({ changed: false });
    const [still] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    expect(still).toMatchObject({ status: "processing", jobId: "job-y" });
    await removeVideoUpload(uploadId);
  });

  it("fails an upload whose file never arrived, and one that was abandoned", async () => {
    const { uploadId } = await startVideoUpload({ productId, variantId: null, alt: "", fileName: "gone.mp4", contentType: "video/mp4" });
    expect(await finishVideoUpload(uploadId)).toMatchObject({ ok: false, message: "The upload didn't finish. Please try again." });
    await removeVideoUpload(uploadId);

    const stale = await startVideoUpload({ productId, variantId: null, alt: "", fileName: "old.mp4", contentType: "video/mp4" });
    await getDb()
      .update(videoUploads)
      .set({ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .where(eq(videoUploads.id, stale.uploadId));
    await checkVideoUploads(productId, waiting);
    const [row] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, stale.uploadId));
    expect(row).toMatchObject({ status: "failed", error: "The upload didn't finish. Please try again." });
    await removeVideoUpload(stale.uploadId);
  });

  it("fails a conversion that was claimed but never got a job id, once it is old", async () => {
    const { uploadId } = await startVideoUpload({ productId, variantId: null, alt: "", fileName: "stuck.mp4", contentType: "video/mp4" });
    const stuck = { status: "processing" as const, jobId: null };
    await getDb().update(videoUploads).set(stuck).where(eq(videoUploads.id, uploadId));
    // Fresh: it may be a conversion that is just starting, so it is left alone.
    await checkVideoUploads(productId, waiting);
    const [fresh] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    expect(fresh.status).toBe("processing");

    await getDb()
      .update(videoUploads)
      .set({ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .where(eq(videoUploads.id, uploadId));
    expect(await checkVideoUploads(productId, waiting)).toMatchObject({ changed: true });
    const [old] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    expect(old.status).toBe("failed");
    expect(old.error).toBeTruthy();
    await removeVideoUpload(uploadId);
  });

  it("checks the stored size, not the browser's word, and deletes an oversize original", async () => {
    // A 500 MB PUT is too heavy for a test, so the limit is passed in (here 3 bytes).
    const { uploadId, row } = await upload(Buffer.from("too big for the limit"));
    const result = await finishVideoUpload(uploadId, waiting, 3);
    expect(result).toMatchObject({ ok: false, message: "That video is too large. Try a shorter clip." });
    expect(await objectSize(row.sourceKey)).toBeUndefined();
    const [failed] = await getDb().select().from(videoUploads).where(eq(videoUploads.id, uploadId));
    expect(failed.status).toBe("failed");
    await removeVideoUpload(uploadId);
  });
});
