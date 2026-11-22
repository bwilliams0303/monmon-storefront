// Seeds local development data. Idempotent: safe to run repeatedly.
// Run with: npm run db:seed
// Not a Next.js module: must not import server-only code.
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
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

const SIZES = ["S", "M", "L", "XL"];
const KIDS_SIZES = ["2T", "3T", "4T", "5T"];
const BABY_SIZES = ["0–3M", "3–6M", "6–12M", "12–18M", "18–24M"];

type SeedProduct = {
  slug: string;
  name: string;
  description: string;
  status: "active" | "draft";
  /** Defaults to adult S–XL. */
  sizes?: readonly string[];
  skuPrefix: string;
  priceCents: number;
  /** The crossed-out "original price"; set means the product is on sale at priceCents. */
  compareAtCents?: number;
  /** color name -> image basename in public/seed (one photo per color) */
  colors: Record<string, string>;
  collections: string[];
  /** "Color/Size" -> stock override; everything else gets DEFAULT_STOCK. */
  stock?: Record<string, number>;
};

const DEFAULT_STOCK = 20;

type SeedCollection = { slug: string; name: string; description: string; kind: "print" | "cut" | "other" };

// kind: "cut" = who it's for (the header's shop links, AUDIENCES in src/lib/catalog/shop.ts),
// "print" = the fabric pattern (listed in id order on the store), "other" = a plain group.
const seedCollections: SeedCollection[] = [
  { slug: "essentials", kind: "other", name: "Essentials", description: "Everyday basics." },
  { slug: "new-arrivals", kind: "other", name: "New Arrivals", description: "Just dropped." },
  // Cuts, in header order.
  {
    slug: "women",
    kind: "cut",
    name: "Women",
    description:
      "Smooth viscose from bamboo, finished with our signature seashell collar. Smooth and soft against the skin, and polished enough to linger in all morning.",
  },
  {
    slug: "men",
    kind: "cut",
    name: "Men",
    description: "Smooth, soft sets with a classic notch collar. Made to match.",
  },
  {
    slug: "kids",
    kind: "cut",
    name: "Kids",
    description: "A little collar, just like mom and dad. Soft sets made to match.",
  },
  {
    slug: "baby",
    kind: "cut",
    name: "Baby",
    description:
      "Made for skin-to-skin moments. Smooth viscose from bamboo, soft against brand-new skin, in zip rompers made for easy night changes.",
  },
  {
    slug: "dog",
    kind: "cut",
    name: "Dog",
    description: "A little something for the dog in your family.",
  },
  // Prints.
  { slug: "blossom", kind: "print", name: "Blossom", description: "Soft florals for soft nights and slow mornings." },
  { slug: "alpine-deer", kind: "print", name: "Alpine Deer", description: "Quiet deer and pines for soft nights and slow mornings." },
  { slug: "pine-and-ornament", kind: "print", name: "Pine & Ornament", description: "Evergreen sprigs and small ornaments." },
];

const seedProducts: SeedProduct[] = [
  {
    slug: "classic-tee",
    name: "Classic Tee",
    description: "A relaxed sleep tee in viscose from bamboo.",
    status: "active",
    skuPrefix: "CT",
    priceCents: 2800,
    colors: { Black: "hand", White: "set-blue" },
    collections: ["essentials"],
    stock: { "Black/XL": 0, "White/S": 1 }, // sold out; last one
  },
  {
    slug: "pocket-tee",
    name: "Pocket Tee",
    description: "A smooth, soft sleep tee in viscose from bamboo, with a chest pocket.",
    status: "active",
    skuPrefix: "PT",
    priceCents: 3200,
    colors: { Navy: "set-pink", Sage: "flatlay" },
    collections: ["essentials", "new-arrivals", "women", "blossom"],
  },
  {
    slug: "everyday-hoodie",
    name: "Everyday Hoodie",
    description: "A relaxed pullover hoodie in viscose from bamboo.",
    status: "active",
    skuPrefix: "EH",
    priceCents: 6400,
    colors: { "Heather Gray": "ornament", Black: "star" },
    collections: ["essentials", "men", "alpine-deer"],
  },
  {
    slug: "crewneck-sweatshirt",
    name: "Crewneck Sweatshirt",
    description: "A soft crewneck pullover in viscose from bamboo.",
    status: "active",
    skuPrefix: "CS",
    priceCents: 5400,
    colors: { Sage: "bed-plant", Navy: "baby-feet" },
    collections: ["new-arrivals", "women", "alpine-deer"],
  },
  {
    slug: "little-lounge-set",
    name: "Little Lounge Set",
    description: "A soft two-piece set for kids in viscose from bamboo, with a little collar like mom and dad's.",
    status: "active",
    skuPrefix: "LL",
    priceCents: 3800,
    colors: { White: "set-blue", Sage: "flatlay" },
    sizes: KIDS_SIZES,
    collections: ["kids", "blossom"],
  },
  {
    slug: "zip-romper",
    name: "Zip Romper",
    description: "A snug zip romper in viscose from bamboo, for easy night changes.",
    status: "active",
    skuPrefix: "ZR",
    priceCents: 3400,
    colors: { White: "baby", Sage: "baby-pink" },
    sizes: BABY_SIZES,
    collections: ["baby"],
  },
  {
    slug: "notch-collar-set",
    name: "Notch Collar Set",
    description: "A relaxed long sleeve set in viscose from bamboo, with a classic notch collar.",
    status: "active",
    skuPrefix: "NC",
    priceCents: 6800,
    colors: { Navy: "set-blue", "Heather Gray": "ornament" },
    collections: ["men"],
  },
  // Pine & Ornament is entirely on sale: every product in it has an original price. Each cut uses a
  // different placeholder photo so the home page carousel has something to flip through.
  {
    slug: "pine-and-ornament-womens-set",
    name: "Pine & Ornament Women's Set",
    description: "A soft long sleeve set in viscose from bamboo, with evergreen sprigs and small ornaments.",
    status: "active",
    skuPrefix: "POW",
    priceCents: 9180,
    compareAtCents: 10800,
    colors: { "Pine & Ornament": "hand" },
    collections: ["women", "pine-and-ornament"],
  },
  {
    slug: "pine-and-ornament-mens-set",
    name: "Pine & Ornament Men's Set",
    description: "A relaxed set with a classic notch collar, in viscose from bamboo with evergreen sprigs and small ornaments.",
    status: "active",
    skuPrefix: "POM",
    priceCents: 9180,
    compareAtCents: 10800,
    colors: { "Pine & Ornament": "star" },
    collections: ["men", "pine-and-ornament"],
  },
  {
    slug: "pine-and-ornament-kids-set",
    name: "Pine & Ornament Kids Set",
    description: "A soft two-piece set for little ones in viscose from bamboo, with a little collar just like mom and dad's.",
    status: "active",
    skuPrefix: "POT",
    priceCents: 5440,
    compareAtCents: 6400,
    sizes: KIDS_SIZES,
    colors: { "Pine & Ornament": "fire" },
    collections: ["kids", "pine-and-ornament"],
  },
  {
    slug: "pine-and-ornament-baby-romper",
    name: "Pine & Ornament Baby Romper",
    description: "A snug zip romper in viscose from bamboo, for easy night changes.",
    status: "active",
    skuPrefix: "POB",
    priceCents: 4080,
    compareAtCents: 4800,
    sizes: BABY_SIZES,
    colors: { "Pine & Ornament": "feet" },
    collections: ["baby", "pine-and-ornament"],
  },
  // Dog bandanas: one size, triangle tie. Same prints and fabric (viscose from bamboo) as the pajamas.
  {
    slug: "alpine-deer-dog-bandana",
    name: "Alpine Deer Dog Bandana",
    description: "A triangle tie bandana for the dog in your family, in our Alpine Deer print. Made from the same viscose from bamboo as our pajamas.",
    status: "active",
    skuPrefix: "ADDB",
    priceCents: 1800,
    sizes: ["One size"],
    colors: { "Alpine Deer": "dog" },
    collections: ["dog", "alpine-deer"],
  },
  {
    slug: "pine-and-ornament-dog-bandana",
    name: "Pine & Ornament Dog Bandana",
    description: "A triangle tie bandana for the dog in your family, in our Pine & Ornament print. Made from the same viscose from bamboo as our pajamas.",
    status: "active",
    skuPrefix: "PODB",
    priceCents: 1530,
    compareAtCents: 1800,
    sizes: ["One size"],
    colors: { "Pine & Ornament": "dog" },
    collections: ["dog", "pine-and-ornament"],
  },
  // Fill in the cuts so every print comes in all five, at full price.
  {
    slug: "blossom-mens-set",
    name: "Blossom Men's Set",
    description: "A relaxed set with a classic notch collar, in viscose from bamboo with soft florals.",
    status: "active",
    skuPrefix: "BLM",
    priceCents: 10800,
    colors: { Blossom: "set-pink" },
    collections: ["men", "blossom"],
  },
  {
    slug: "blossom-baby-romper",
    name: "Blossom Baby Romper",
    description: "A snug zip romper in viscose from bamboo, for easy night changes.",
    status: "active",
    skuPrefix: "BLB",
    priceCents: 4800,
    sizes: BABY_SIZES,
    colors: { Blossom: "baby-pink" },
    collections: ["baby", "blossom"],
  },
  {
    slug: "blossom-dog-bandana",
    name: "Blossom Dog Bandana",
    description: "A triangle tie bandana for the dog in your family, in our Blossom print. Made from the same viscose from bamboo as our pajamas.",
    status: "active",
    skuPrefix: "BLDB",
    priceCents: 1800,
    sizes: ["One size"],
    colors: { Blossom: "dog" },
    collections: ["dog", "blossom"],
  },
  {
    slug: "alpine-deer-kids-set",
    name: "Alpine Deer Kids Set",
    description: "A soft two-piece set for little ones in viscose from bamboo, with a little collar just like mom and dad's.",
    status: "active",
    skuPrefix: "ADK",
    priceCents: 6400,
    sizes: KIDS_SIZES,
    colors: { "Alpine Deer": "kid-book" },
    collections: ["kids", "alpine-deer"],
  },
  {
    slug: "alpine-deer-baby-romper",
    name: "Alpine Deer Baby Romper",
    description: "A snug zip romper in viscose from bamboo, for easy night changes.",
    status: "active",
    skuPrefix: "ADB",
    priceCents: 4800,
    sizes: BABY_SIZES,
    colors: { "Alpine Deer": "baby" },
    collections: ["baby", "alpine-deer"],
  },
  {
    slug: "limited-drop-jacket",
    name: "Limited Drop Jacket",
    description: "Not released yet. Draft product for admin testing.",
    status: "draft",
    skuPrefix: "LJ",
    priceCents: 9800,
    colors: { Black: "star" },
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
          set: { name: c.name, description: c.description, kind: c.kind },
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
          // A new product goes first (existing ones keep their place).
          position: sql`(select coalesce(min(${products.position}), 0) - 1 from ${products})`,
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
        for (const size of p.sizes ?? SIZES) {
          const sku = `${p.skuPrefix}-${abbreviate(color)}-${size}`;
          const [variant] = await tx
            .insert(variants)
            .values({
              productId: product.id,
              sku,
              size,
              color,
              priceCents: p.priceCents,
              compareAtCents: p.compareAtCents ?? null,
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
                compareAtCents: p.compareAtCents ?? null,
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

      // Memberships are replaced wholesale too, so a collection dropped from this list (or added by
      // hand) doesn't linger after a re-seed. Deleted first, so the delete can't undo the inserts.
      const wanted = p.collections.map((slug) => collectionId.get(slug)!);
      await tx
        .delete(productCollections)
        .where(
          and(
            eq(productCollections.productId, product.id),
            wanted.length > 0 ? notInArray(productCollections.collectionId, wanted) : undefined,
          ),
        );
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
