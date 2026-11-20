// Uploads the home hero video files to the images bucket under site/hero/v1/.
// Run with: npm run media:upload-hero -- <folder holding hero-1080.webm, hero-1080.mp4, hero-720.mp4>
//
// Local development: needs S3_ENDPOINT (the S3 emulator from `npm run db:up`, normally
// http://localhost:9090, set in .env.local). Without it the script refuses to run, so it can never
// reach AWS by accident. Real AWS needs the explicit `--aws` flag AND the owner's approval first.
// Not a Next.js module: must not import server-only code.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { HERO_VIDEO_FILES, heroVideoKey } from "../src/lib/hero-video/urls.ts";

// Same as storage.ts in src/lib/images: files never change under a key, so caches may keep them forever.
const CACHE_CONTROL = "public, max-age=31536000, immutable";

const args = process.argv.slice(2);
const aws = args.includes("--aws");
const folder = args.find((arg) => !arg.startsWith("--"));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!folder) fail("Usage: npm run media:upload-hero -- <folder> [--aws]");

const { AWS_REGION, IMAGES_BUCKET, S3_ENDPOINT } = process.env;
if (!AWS_REGION) fail("AWS_REGION is not set (see .env.example).");
if (!IMAGES_BUCKET) fail("IMAGES_BUCKET is not set (see .env.example).");
if (!S3_ENDPOINT && !aws) {
  fail("S3_ENDPOINT is not set, so this would upload to real AWS. Start the emulator (npm run db:up) and set S3_ENDPOINT=http://localhost:9090, or pass --aws if you really mean AWS.");
}
if (S3_ENDPOINT && aws) fail("Pass either S3_ENDPOINT (emulator) or --aws, not both.");

// Emulators need path-style URLs and accept any credentials; the SDK still wants some.
const client = new S3Client(
  S3_ENDPOINT
    ? {
        region: AWS_REGION,
        endpoint: S3_ENDPOINT,
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "local",
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "local",
        },
      }
    : { region: AWS_REGION },
);

for (const { name, contentType } of Object.values(HERO_VIDEO_FILES)) {
  const body = await readFile(join(folder, name)).catch(() => fail(`Missing file: ${join(folder, name)}`));
  const key = heroVideoKey(name);
  await client.send(
    new PutObjectCommand({
      Bucket: IMAGES_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: CACHE_CONTROL,
    }),
  );
  console.log(`Uploaded ${key} (${(body.length / 1024 / 1024).toFixed(1)} MB, ${contentType})`);
}
