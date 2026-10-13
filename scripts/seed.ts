// Seeds local development data. Idempotent: safe to run repeatedly.
// Run with: npm run db:seed
// Not a Next.js module: must not import server-only code.
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { createPool } from "../src/lib/db/connect.ts";
import * as schema from "../src/lib/db/schema.ts";

const {
  collections,
  discountCodes,
  images,
  productCollections,
  products,
  variants,
} = schema;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set (see .env.example).");
  process.exit(1);
}

const SIZES = ["S", "M", "L", "XL"] as const;

type SeedProduct = {
  slug: string;
  name: string;
  description: string;
  status: "active" | "draft";
  skuPrefix: string;
  priceCents: number;
  /** color name -> placeholder image basename in public/seed */
  colors: Record<string, string>;
  collections: string[];
  /** "Color/Size" -> stock override; everything else gets DEFAULT_STOCK. */
  stock?: Record<string, number>;
};

const DEFAULT_STOCK = 20;

const seedCollections = [
  { slug: "essentials", name: "Essentials", description: "Everyday basics." },
  { slug: "new-arrivals", name: "New Arrivals", description: "Just dropped." },
  // The header's shop links (src/lib/nav.ts).
  { slug: "women", name: "Women", description: "Soft sets for slow mornings." },
  { slug: "baby", name: "Baby", description: "Soft basics for the littlest ones." },
];

const seedProducts: SeedProduct[] = [
  {
    slug: "classic-tee",
    name: "Classic Tee",
    description: "Midweight cotton tee with a relaxed fit.",
    status: "active",
    skuPrefix: "CT",
    priceCents: 2800,
    colors: { Black: "black", White: "white" },
    collections: ["essentials", "baby"],
    stock: { "Black/XL": 0, "White/S": 1 }, // sold out; last one
  },
  {
    slug: "pocket-tee",
    name: "Pocket Tee",
    description: "Soft garment-dyed tee with a chest pocket.",
    status: "active",
    skuPrefix: "PT",
    priceCents: 3200,
    colors: { Navy: "navy", Sage: "sage" },
    collections: ["essentials", "new-arrivals", "women"],
  },
  {
    slug: "everyday-hoodie",
    name: "Everyday Hoodie",
    description: "Heavyweight fleece pullover hoodie.",
    status: "active",
    skuPrefix: "EH",
    priceCents: 6400,
    colors: { "Heather Gray": "heather", Black: "black" },
    collections: ["essentials"],
  },
  {
    slug: "crewneck-sweatshirt",
    name: "Crewneck Sweatshirt",
    description: "Brushed-back fleece crewneck.",
    status: "active",
    skuPrefix: "CS",
    priceCents: 5400,
    colors: { Sage: "sage", Navy: "navy" },
    collections: ["new-arrivals", "women"],
  },
  {
    slug: "limited-drop-jacket",
    name: "Limited Drop Jacket",
    description: "Not released yet. Draft product for admin testing.",
    status: "draft",
    skuPrefix: "LJ",
    priceCents: 9800,
    colors: { Black: "black" },
    collections: [],
  },
];

const abbreviate = (color: string) =>
  color.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();

const pool = createPool(url);
const db = drizzle({ client: pool, schema });

try {
  await db.transaction(async (tx) => {
    // Collections
    for (const c of seedCollections) {
      await tx
        .insert(collections)
        .values(c)
        .onConflictDoUpdate({
          target: collections.slug,
          set: { name: c.name, description: c.description },
        });
    }
    const collectionRows = await tx
      .select()
      .from(collections)
      .where(inArray(collections.slug, seedCollections.map((c) => c.slug)));
    const collectionId = new Map(collectionRows.map((c) => [c.slug, c.id]));

    for (const p of seedProducts) {
      const [product] = await tx
        .insert(products)
        .values({
          slug: p.slug,
          name: p.name,
          description: p.description,
          status: p.status,
        })
        .onConflictDoUpdate({
          target: products.slug,
          set: {
            name: p.name,
            description: p.description,
            status: p.status,
            updatedAt: new Date(),
          },
        })
        .returning();

      // Variants: stock is only set on first insert so re-seeding does not reset it.
      let position = 0;
      const firstVariantByColor = new Map<string, number>();
      for (const [color] of Object.entries(p.colors)) {
        for (const size of SIZES) {
          const sku = `${p.skuPrefix}-${abbreviate(color)}-${size}`;
          const [variant] = await tx
            .insert(variants)
            .values({
              productId: product.id,
              sku,
              size,
              color,
              priceCents: p.priceCents,
              stock: p.stock?.[`${color}/${size}`] ?? DEFAULT_STOCK,
              position: position++,
            })
            .onConflictDoUpdate({
              target: variants.sku,
              set: {
                productId: product.id,
                size,
                color,
                priceCents: p.priceCents,
                position: position - 1,
              },
            })
            .returning();
          if (!firstVariantByColor.has(color)) {
            firstVariantByColor.set(color, variant.id);
          }
        }
      }

      // Images have no natural key: replace this product's images wholesale.
      await tx.delete(images).where(eq(images.productId, product.id));
      let imagePosition = 0;
      for (const [color, file] of Object.entries(p.colors)) {
        await tx.insert(images).values({
          productId: product.id,
          variantId: firstVariantByColor.get(color),
          alt: `${p.name} in ${color} (placeholder)`,
          url400: `/seed/${file}-400.webp`,
          url800: `/seed/${file}-800.webp`,
          url1600: `/seed/${file}-1600.webp`,
          width: 1600,
          height: 2000,
          position: imagePosition++,
        });
      }

      for (const slug of p.collections) {
        await tx
          .insert(productCollections)
          .values({ productId: product.id, collectionId: collectionId.get(slug)! })
          .onConflictDoNothing();
      }
    }

    // Sample discount mirror row. Stripe ids are placeholders, NOT real Stripe objects.
    await tx
      .insert(discountCodes)
      .values({
        code: "WELCOME10",
        stripePromotionCodeId: "SEED_PLACEHOLDER_promo_not_in_stripe",
        stripeCouponId: "SEED_PLACEHOLDER_coupon_not_in_stripe",
        percentOff: 10,
      })
      .onConflictDoNothing({ target: discountCodes.code });
  });

  console.log("Seed complete.");
} finally {
  await pool.end();
}
