import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, products } from "@/lib/db";
import { env, resetEnvCache } from "@/lib/env";
import { deleteProductImage, uploadProductImage } from "./index";
import { processImage } from "./process";
import { deleteImageObjects, uploadVariants } from "./storage";

// Integration tests against the local S3 emulator (docker compose up -d s3):
//   S3_ENDPOINT=http://localhost:9090 npm test
// The database test also needs DATABASE_URL (see README). Values the emulator
// doesn't care about are filled in with dummies.
const s3Endpoint = process.env.S3_ENDPOINT;
const hasDb = Boolean(process.env.DATABASE_URL);

const defaults: Record<string, string> = {
  DATABASE_URL: "postgres://unused@localhost/unused",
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

async function photo(width: number, height: number) {
  return sharp({
    create: { width, height, channels: 3, background: "#cc6633" },
  })
    .jpeg()
    .toBuffer();
}

async function listKeys(prefix: string) {
  const client = new S3Client({
    region: env().AWS_REGION,
    endpoint: s3Endpoint,
    forcePathStyle: true,
  });
  const out = await client.send(
    new ListObjectsV2Command({ Bucket: env().IMAGES_BUCKET, Prefix: prefix }),
  );
  return (out.Contents ?? []).map((o) => o.Key);
}

describe.skipIf(!s3Endpoint)("image storage (S3 emulator)", () => {
  beforeAll(() => {
    for (const [key, value] of Object.entries(defaults)) {
      process.env[key] ??= value;
    }
    resetEnvCache();
  });

  it("uploads variants that are served over HTTP, then deletes them", async () => {
    const processed = await processImage(await photo(2000, 1000));
    const uploaded = await uploadVariants(987654, processed);

    for (const [url, width] of [
      [uploaded.url400, 400],
      [uploaded.url800, 800],
      [uploaded.url1600, 1600],
    ] as const) {
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/webp");
      expect(res.headers.get("cache-control")).toBe(
        "public, max-age=31536000, immutable",
      );
      const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      expect(meta).toMatchObject({ format: "webp", width, height: width / 2 });
    }

    await deleteImageObjects([uploaded.url400, uploaded.url800, uploaded.url1600]);
    expect((await fetch(uploaded.url400)).status).toBe(404);
  });
});

// The S3 emulator is shared by every suite on this machine, including suites run against other copies
// of the database (which hand out the same product ids). So these tests only look at, and only delete,
// the objects their own uploads made: each upload's keys share a random id.
describe.skipIf(!s3Endpoint || !hasDb)("uploadProductImage (S3 + Postgres)", () => {
  let productId: number;
  const uploadIds: string[] = [];
  const keysOf = async (id: number) => {
    const keys = await listKeys(`products/${id}/`);
    return keys.filter((key) => uploadIds.some((uploadId) => key?.includes(uploadId)));
  };
  /** The random id in an uploaded image's URLs (`products/<product>/<id>-<width>.webp`). */
  const remember = (url: string) => {
    uploadIds.push(url.split("/").pop()!.replace(/-\d+\.webp$/, ""));
  };

  beforeAll(async () => {
    for (const [key, value] of Object.entries(defaults)) {
      process.env[key] ??= value;
    }
    resetEnvCache();
    const [product] = await getDb()
      .insert(products)
      .values({ slug: `test-${crypto.randomUUID()}`, name: "Image test" })
      .returning();
    productId = product.id;
  });

  afterAll(async () => {
    // Cascades to the product's images rows.
    await getDb().delete(products).where(eq(products.id, productId));
    for (const key of await keysOf(productId)) {
      await deleteImageObjects([`${env().IMAGES_CDN_URL}/${key}`]);
    }
  });

  it("stores rows at increasing positions and deletes both rows and objects", async () => {
    const first = await uploadProductImage({
      productId,
      alt: "first",
      data: await photo(1800, 1200),
    });
    const second = await uploadProductImage({
      productId,
      alt: "second",
      data: await photo(300, 300),
    });
    remember(first.url400);
    remember(second.url400);

    expect([first.position, second.position]).toEqual([0, 1]);
    expect(first).toMatchObject({ width: 1600, height: 1067, alt: "first" });
    expect(second).toMatchObject({ width: 300, height: 300 });
    expect(second.url400).toBe(second.url1600);
    for (const url of [first.url400, first.url800, first.url1600]) {
      expect((await fetch(url)).status).toBe(200);
    }

    expect(await deleteProductImage(first.id)).toBe(true);
    expect((await fetch(first.url1600)).status).toBe(404);
    expect(await deleteProductImage(first.id)).toBe(false);
    await deleteProductImage(second.id);
    expect(await keysOf(productId)).toEqual([]);
  });

  it("removes uploaded objects when the insert fails", async () => {
    // A product id no database here has, picked at random so suites sharing the emulator use different ones.
    const missingProductId = 2_000_000_000 + Math.floor(Math.random() * 100_000_000);
    await expect(
      uploadProductImage({
        productId: missingProductId,
        alt: "",
        data: await photo(1000, 1000),
      }),
    ).rejects.toThrow();
    expect(await listKeys(`products/${missingProductId}/`)).toEqual([]);
  });
});
