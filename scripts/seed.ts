// Seeds local development data. Idempotent: safe to run repeatedly.
// Run with: npm run db:seed
// Not a Next.js module: must not import server-only code.
import { eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { createPool } from "../src/lib/db/connect.ts";
import * as schema from "../src/lib/db/schema.ts";

const {
  collections,
  discountCodes,
  images,
  packagePresets,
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

/** One folded unit: weight in ounces and size in inches. Sample numbers only; the real ones are entered in the admin. */
type Fold = { weightOz: number; lengthIn: number; widthIn: number; heightIn: number };

type SeedProduct = {
  slug: string;
  name: string;
  description: string;
  status: "active" | "draft";
  skuPrefix: string;
  priceCents: number;
  fold: Fold;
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
      "Silky-soft bamboo sets with our scalloped round collar. Every print matches the rest of the family.",
  },
  {
    slug: "men",
    name: "Men",
    description: "Silky-soft bamboo sets with a classic notch collar. Made to match the whole family.",
  },
  {
    slug: "kids",
    name: "Kids",
    description:
      "A little collar, just like mom and dad. Soft bamboo that helps little ones settle in for the night.",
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

// Sample package sizes (inner dimensions, empty weight). "Holds up to" is optional and left blank:
// packages are chosen by size.
const seedPackages = [
  { name: "Small poly mailer", lengthIn: 10, widthIn: 13, heightIn: 2, weightOz: 1 },
  { name: "Large poly mailer", lengthIn: 14.5, widthIn: 19, heightIn: 4, weightOz: 2 },
  { name: "Medium box", lengthIn: 12, widthIn: 10, heightIn: 6, weightOz: 10 },
  { name: "Large box", lengthIn: 16, widthIn: 12, heightIn: 8, weightOz: 16 },
];

const seedProducts: SeedProduct[] = [
  {
    slug: "classic-tee",
    name: "Classic Tee",
    description: "Midweight cotton tee with a relaxed fit.",
    status: "active",
    skuPrefix: "CT",
    priceCents: 2800,
    fold: { weightOz: 8, lengthIn: 11, widthIn: 9, heightIn: 1.5 },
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
    fold: { weightOz: 8, lengthIn: 11, widthIn: 9, heightIn: 1.5 },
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
    fold: { weightOz: 24, lengthIn: 14, widthIn: 11, heightIn: 3 },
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
    fold: { weightOz: 20, lengthIn: 13, widthIn: 10, heightIn: 2.5 },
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
    fold: { weightOz: 7, lengthIn: 9, widthIn: 7, heightIn: 1.5 }, // a toddler set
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
    fold: { weightOz: 14, lengthIn: 11, widthIn: 9, heightIn: 2 }, // an adult set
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
    fold: { weightOz: 30, lengthIn: 16, widthIn: 12, heightIn: 4 },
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

      // Variants: stock is only set on first insert so re-seeding does not reset it. Weight and folded
      // size fill in only where they are still empty, so re-seeding never overwrites what an admin typed.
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
              weightOz: p.fold.weightOz,
              lengthIn: p.fold.lengthIn,
              widthIn: p.fold.widthIn,
              heightIn: p.fold.heightIn,
              position: position++,
            })
            .onConflictDoUpdate({
              target: variants.sku,
              set: {
                productId: product.id,
                size,
                color,
                priceCents: p.priceCents,
                weightOz: sql`coalesce(${variants.weightOz}, ${p.fold.weightOz})`,
                lengthIn: sql`coalesce(${variants.lengthIn}, ${p.fold.lengthIn})`,
                widthIn: sql`coalesce(${variants.widthIn}, ${p.fold.widthIn})`,
                heightIn: sql`coalesce(${variants.heightIn}, ${p.fold.heightIn})`,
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

    // Sample packages: added once by name, never changed afterwards.
    const existing = await tx.select({ name: packagePresets.name }).from(packagePresets);
    const have = new Set(existing.map((row) => row.name));
    for (const preset of seedPackages) {
      if (!have.has(preset.name)) await tx.insert(packagePresets).values(preset);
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
