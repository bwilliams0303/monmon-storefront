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

// This data is made up: placeholder photos, invented fabrics and a fake discount code. It must
// never land in a database customers can see (staging or production), so only a local database
// is allowed. Set SEED_ALLOW_REMOTE=1 to override, e.g. for a throwaway remote database.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "postgres"]);
let host = "";
try {
  const parsed = new URL(url);
  // libpq-style `?host=` / `?hostaddr=` overrides the hostname, so a URL that names localhost could
  // still connect elsewhere. Treat any such URL as not local.
  if (!parsed.searchParams.has("host") && !parsed.searchParams.has("hostaddr")) host = parsed.hostname;
} catch {
  // An unparseable URL is treated as not local.
}
if (!LOCAL_HOSTS.has(host) && process.env.SEED_ALLOW_REMOTE !== "1") {
  console.error(
    `Refusing to seed "${host || "an unreadable database URL"}": the seed data is made up and only for local databases.`,
  );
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
  // Audiences: the header's shop links (AUDIENCES in src/lib/catalog/shop.ts).
  {
    slug: "women",
    name: "Women",
    description:
      "Silky-soft sets with our scalloped round collar. Every print matches the rest of the family.",
  },
  {
    slug: "men",
    name: "Men",
    description: "Silky-soft sets with a classic notch collar. Made to match the whole family.",
  },
  {
    slug: "kids",
    name: "Kids",
    description: "A little collar, just like mom and dad. Soft sets made to match the whole family.",
  },
  {
    slug: "baby",
    name: "Baby",
    description:
      "Zip rompers for the littlest ones, in every family print. Easy on, easy changes, soft all night.",
  },
  // This season's prints (PRINT_SLUGS in src/lib/catalog/shop.ts).
  { slug: "blossom", name: "Blossom", description: "Soft florals for her, the girls and the baby." },
  { slug: "alpine-deer", name: "Alpine Deer", description: "Quiet deer and pines for the whole family." },
  { slug: "pine-and-ornament", name: "Pine & Ornament", description: "Evergreen sprigs and small ornaments." },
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
    collections: ["essentials", "baby", "pine-and-ornament"],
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
    collections: ["essentials", "new-arrivals", "women", "blossom"],
  },
  {
    slug: "everyday-hoodie",
    name: "Everyday Hoodie",
    description: "Heavyweight fleece pullover hoodie.",
    status: "active",
    skuPrefix: "EH",
    priceCents: 6400,
    colors: { "Heather Gray": "heather", Black: "black" },
    collections: ["essentials", "men", "alpine-deer"],
  },
  {
    slug: "crewneck-sweatshirt",
    name: "Crewneck Sweatshirt",
    description: "Brushed-back fleece crewneck.",
    status: "active",
    skuPrefix: "CS",
    priceCents: 5400,
    colors: { Sage: "sage", Navy: "navy" },
    collections: ["new-arrivals", "women", "alpine-deer"],
  },
  {
    slug: "little-lounge-set",
    name: "Little Lounge Set",
    description: "A soft two-piece set for kids, with a little collar like mom and dad's.",
    status: "active",
    skuPrefix: "LL",
    priceCents: 3800,
    colors: { White: "white", Sage: "sage" },
    collections: ["kids", "blossom"],
  },
  {
    slug: "notch-collar-set",
    name: "Notch Collar Set",
    description: "A relaxed long sleeve set with a classic notch collar.",
    status: "active",
    skuPrefix: "NC",
    priceCents: 6800,
    colors: { Navy: "navy", "Heather Gray": "heather" },
    collections: ["men", "pine-and-ornament"],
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
