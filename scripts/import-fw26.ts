// Loads the FW26 collection (scripts/fw26/catalog.ts) and its photos (scripts/fw26/photos.ts) into a
// stage's database and image bucket. Safe to run again: products match by slug, variants by SKU,
// photos are replaced, nothing outside the 14 FW26 products is changed.
//
// Dry run (default) prints the plan and checks every photo file. --apply writes. --photos also
// replaces each product's photos (process to WebP 400/800/1600 like the admin upload, upload, swap rows).
//
// Local:      DATABASE_URL=postgres://...localhost.../monmon_x S3_ENDPOINT=http://localhost:9090 \
//             IMAGES_BUCKET=... IMAGES_CDN_URL=... node scripts/import-fw26.ts --apply --photos
// Deployed:   AWS_PROFILE=monmon npx sst shell --stage production -- \
//             env IMAGES_BUCKET=... IMAGES_CDN_URL=... node scripts/import-fw26.ts --apply --photos
//             (sst shell provides the stage's DatabaseUrl secret, never printed, and its own temporary AWS
//             credentials: don't unset AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, or S3 refuses the upload.
//             Do unset a DATABASE_URL or S3_ENDPOINT from your shell. Ran on production 2026-11-20.)
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { DeleteObjectsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { createPool } from "../src/lib/db/connect.ts";
import * as schema from "../src/lib/db/schema.ts";
import { processImage, type ProcessedImage } from "../src/lib/images/process.ts";
import {
  DOC_TOTALS,
  descriptionOf,
  FW26_PRINTS,
  FW26_PRODUCTS,
  SALE_PRINT,
  salePriceCents,
} from "./fw26/catalog.ts";
import { DOG_PLACEHOLDER, FW26_PHOTOS } from "./fw26/photos.ts";

const { products, variants, images, collections, productCollections } = schema;
const root = resolve(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const withPhotos = args.has("--photos");
const CACHE_CONTROL = "public, max-age=31536000, immutable";

function fail(message: string): never {
  console.error(`✕ ${message}`);
  process.exit(1);
}

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const linked = process.env.SST_RESOURCE_DatabaseUrl;
  if (linked) return (JSON.parse(linked) as { value: string }).value;
  return fail("No DATABASE_URL, and not inside `sst shell`.");
}

// ---------- checks that need no database ----------
const totals = { adult: 0, kids: 0, baby: 0, dog: 0 };
for (const p of FW26_PRODUCTS) {
  const stock = p.variants.reduce((n, v) => n + v.stock, 0);
  if (p.collections.includes("women") || p.collections.includes("men")) totals.adult += stock;
  else if (p.collections.includes("kids")) totals.kids += stock;
  else if (p.collections.includes("baby")) totals.baby += stock;
  else if (p.collections.includes("dog")) totals.dog += stock;
}
for (const key of Object.keys(DOC_TOTALS) as (keyof typeof DOC_TOTALS)[]) {
  if (totals[key] !== DOC_TOTALS[key]) fail(`Stock for ${key} is ${totals[key]}, the doc says ${DOC_TOTALS[key]}.`);
}
const skus = FW26_PRODUCTS.flatMap((p) => p.variants.map((v) => v.sku));
if (new Set(skus).size !== skus.length) fail("Duplicate SKU in the catalog.");
for (const p of FW26_PRODUCTS) if (!FW26_PHOTOS[p.slug]?.length) fail(`No photos listed for ${p.slug}.`);

const expandHome = (path: string) => (path.startsWith("~/") ? join(homedir(), path.slice(2)) : path);
const placeholderPath = join(root, "scripts/fw26/dog-placeholder.png");
const sourcePath = (entry: string) => (entry === DOG_PLACEHOLDER ? placeholderPath : expandHome(entry));
const missing = [...new Set(Object.values(FW26_PHOTOS).flat())].filter((e) => !existsSync(sourcePath(e)));
if (missing.length > 0) fail(`Missing photo files:\n  ${missing.join("\n  ")}`);

// ---------- database ----------
const url = databaseUrl();
const host = new URL(url).hostname;
const pool = createPool(url);
const db = drizzle(pool, { schema });

console.log(`${apply ? "APPLY" : "DRY RUN"} on database host ${host}${withPhotos ? ", with photos" : ""}`);
console.log(`Stock check: ${totals.adult} adult sets, ${totals.kids} kids' sets, ${totals.baby} baby rompers, ${totals.dog} dog bandanas (matches the doc).`);

const fw26Slugs = FW26_PRODUCTS.map((p) => p.slug);
const others = await db
  .select({ slug: products.slug, status: products.status })
  .from(products)
  .where(notInArray(products.slug, fw26Slugs));
const otherActive = others.filter((o) => o.status === "active");
console.log(
  `Other products already in this database: ${others.length} (${otherActive.length} active)${otherActive.length ? `: ${otherActive.map((o) => o.slug).join(", ")}` : ""}. They are left alone.`,
);

const allCollections = await db.select().from(collections);
const bySlug = new Map(allCollections.map((c) => [c.slug, c]));
for (const cut of ["women", "men", "kids", "baby", "dog"]) {
  if (!bySlug.has(cut)) fail(`Cut collection "${cut}" is missing (it comes from migration 0015). Run migrations first.`);
}

for (const p of FW26_PRODUCTS) {
  const onSale = p.collections.includes(SALE_PRINT);
  const price = onSale ? salePriceCents(p.priceCents) : p.priceCents;
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  console.log(
    `  ${p.name}: ${p.variants.length} sizes, ${p.variants.reduce((n, v) => n + v.stock, 0)} in stock, ${money(price)}${onSale ? ` (was ${money(p.priceCents)})` : ""}, in ${p.collections.join(" + ")}, ${FW26_PHOTOS[p.slug].length} photo(s)`,
  );
}

if (!apply) {
  console.log("Dry run only. Add --apply to write (and --photos to replace photos).");
  await pool.end();
  process.exit(0);
}

// Print collections: create any that are missing; fill an empty description, never overwrite one.
for (const print of FW26_PRINTS) {
  const existing = bySlug.get(print.slug);
  if (!existing) {
    const [row] = await db
      .insert(collections)
      .values({ slug: print.slug, name: print.name, description: print.description, kind: "print" })
      .returning();
    bySlug.set(print.slug, row);
    console.log(`Created print collection ${print.name}.`);
  } else if (!existing.description.trim()) {
    await db.update(collections).set({ description: print.description }).where(eq(collections.id, existing.id));
  }
}

// Products, variants and collection membership, one transaction per product.
const productIds = new Map<string, number>();
for (const [index, p] of FW26_PRODUCTS.entries()) {
  const onSale = p.collections.includes(SALE_PRINT);
  const priceCents = onSale ? salePriceCents(p.priceCents) : p.priceCents;
  const compareAtCents = onSale ? p.priceCents : null;
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(products)
      .values({
        slug: p.slug,
        name: p.name,
        description: descriptionOf(p),
        status: "active",
        position: sql`(select coalesce(min(${products.position}), 0) - 1 from ${products})`,
      })
      .onConflictDoUpdate({
        target: products.slug,
        set: { name: p.name, description: descriptionOf(p), status: "active", updatedAt: new Date() },
      })
      .returning({ id: products.id });

    for (const [position, v] of p.variants.entries()) {
      const values = { productId: row.id, sku: v.sku, size: v.size, color: p.color, priceCents, compareAtCents, stock: v.stock, position, active: true };
      const [taken] = await tx.select({ productId: variants.productId }).from(variants).where(eq(variants.sku, v.sku));
      if (taken && taken.productId !== row.id) throw new Error(`SKU ${v.sku} already belongs to another product.`);
      await tx.insert(variants).values(values).onConflictDoUpdate({ target: variants.sku, set: values });
    }
    // Sizes no longer in the doc stay for old orders but stop selling.
    await tx
      .update(variants)
      .set({ active: false })
      .where(and(eq(variants.productId, row.id), notInArray(variants.sku, p.variants.map((v) => v.sku))));

    const wanted = p.collections.map((slug) => bySlug.get(slug)!.id);
    await tx
      .delete(productCollections)
      .where(and(eq(productCollections.productId, row.id), notInArray(productCollections.collectionId, wanted)));
    for (const collectionId of wanted) {
      await tx
        .insert(productCollections)
        .values({ productId: row.id, collectionId, position: index })
        .onConflictDoUpdate({
          target: [productCollections.productId, productCollections.collectionId],
          set: { position: index },
        });
    }
    return row.id;
  });
  productIds.set(p.slug, id);
  console.log(`✓ ${p.name} (id ${id})`);
}

// ---------- photos ----------
if (withPhotos) {
  const bucket = process.env.IMAGES_BUCKET ?? fail("IMAGES_BUCKET is not set.");
  const cdn = (process.env.IMAGES_CDN_URL ?? fail("IMAGES_CDN_URL is not set.")).replace(/\/+$/, "");
  const endpoint = process.env.S3_ENDPOINT || undefined;
  const s3 = new S3Client(
    endpoint
      ? { region: process.env.AWS_REGION ?? "us-west-2", endpoint, forcePathStyle: true, credentials: { accessKeyId: "local", secretAccessKey: "local" } }
      : { region: process.env.AWS_REGION ?? "us-west-2" },
  );
  const work = mkdtempSync(join(tmpdir(), "fw26-"));
  const processed = new Map<string, ProcessedImage>();

  async function load(entry: string): Promise<ProcessedImage> {
    const cached = processed.get(entry);
    if (cached) return cached;
    let file = sourcePath(entry);
    const ext = extname(file).toLowerCase();
    if (ext === ".heic" || ext === ".dng") {
      const out = join(work, `${randomUUID()}.jpg`);
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "92", file, "--out", out], { stdio: "ignore" });
      file = out;
    }
    const result = await processImage(readFileSync(file));
    processed.set(entry, result);
    return result;
  }

  try {
    for (const p of FW26_PRODUCTS) {
      const productId = productIds.get(p.slug)!;
      const written: string[] = [];
      const rows: (typeof images.$inferInsert)[] = [];
      for (const [position, entry] of FW26_PHOTOS[p.slug].entries()) {
        const img = await load(entry);
        const id = randomUUID();
        const keyFor = (width: number) => `products/${productId}/${id}-${width}.webp`;
        for (const v of img.variants) {
          await s3.send(new PutObjectCommand({ Bucket: bucket, Key: keyFor(v.width), Body: v.data, ContentType: "image/webp", CacheControl: CACHE_CONTROL }));
          written.push(keyFor(v.width));
        }
        const urlFor = (size: 400 | 800 | 1600) => `${cdn}/${keyFor(img.bySize[size].width)}`;
        rows.push({
          productId,
          alt: entry === DOG_PLACEHOLDER ? `${p.name}: photos in the works` : p.name,
          url400: urlFor(400),
          url800: urlFor(800),
          url1600: urlFor(1600),
          width: img.original.width,
          height: img.original.height,
          position,
        });
      }
      const old = await db.transaction(async (tx) => {
        const previous = await tx.select({ url400: images.url400, url800: images.url800, url1600: images.url1600 }).from(images).where(eq(images.productId, productId));
        await tx.delete(images).where(eq(images.productId, productId));
        await tx.insert(images).values(rows);
        return previous;
      });
      const oldKeys = [...new Set(old.flatMap((r) => [r.url400, r.url800, r.url1600]))]
        .filter((u) => u.startsWith(`${cdn}/`))
        .map((u) => u.slice(cdn.length + 1));
      if (oldKeys.length > 0) {
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: oldKeys.map((Key) => ({ Key })) } }));
      }
      console.log(`✓ photos for ${p.name}: ${rows.length} (${written.length} files)`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const check = await db
  .select({ slug: products.slug })
  .from(products)
  .where(and(inArray(products.slug, fw26Slugs), eq(products.status, "active")));
console.log(`Done: ${check.length} of ${FW26_PRODUCTS.length} FW26 products are active.`);
await pool.end();
