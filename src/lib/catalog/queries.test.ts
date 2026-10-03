import { afterAll, describe, expect, it } from "vitest";
import {
  getActiveProducts,
  getCollectionBySlug,
  getCollections,
  getProductBySlug,
  getProductsInCollection,
  getSitemapEntries,
} from "./queries";
import {
  collections,
  createTestDb,
  databaseUrl,
  images,
  productCollections,
  products,
  stockHolds,
  tag,
  variants,
  type TestTx,
} from "./test-db";

describe.skipIf(!databaseUrl)("catalog queries (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  type Seed = {
    status?: "draft" | "active" | "archived";
    variants: {
      color: string;
      size: string;
      priceCents: number;
      stock: number;
      active?: boolean;
    }[];
  };

  async function insertProduct(tx: TestTx, id: string, seed: Seed) {
    const [product] = await tx
      .insert(products)
      .values({ slug: `test-${id}`, name: `Test ${id}`, status: seed.status ?? "active" })
      .returning();
    const rows = await tx
      .insert(variants)
      .values(
        seed.variants.map((v, i) => ({
          productId: product.id,
          sku: `TEST-${id}-${i}`,
          position: i,
          ...v,
        })),
      )
      .returning();
    return { product, variants: rows };
  }

  const imageValues = (productId: number, variantId: number | null, position: number) => ({
    productId,
    variantId,
    alt: "alt",
    url400: "/x-400.webp",
    url800: "/x-800.webp",
    url1600: "/x-1600.webp",
    width: 1600,
    height: 2000,
    position,
  });

  it("returns only active products, with price and sold-out state", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      await insertProduct(tx, `${id}-live`, {
        variants: [
          { color: "Black", size: "S", priceCents: 2800, stock: 0 },
          { color: "Black", size: "M", priceCents: 3200, stock: 1 },
        ],
      });
      await insertProduct(tx, `${id}-soldout`, {
        variants: [{ color: "Black", size: "S", priceCents: 1000, stock: 0 }],
      });
      await insertProduct(tx, `${id}-draft`, {
        status: "draft",
        variants: [{ color: "Black", size: "S", priceCents: 1000, stock: 5 }],
      });
      await insertProduct(tx, `${id}-archived`, {
        status: "archived",
        variants: [{ color: "Black", size: "S", priceCents: 1000, stock: 5 }],
      });

      const list = (await getActiveProducts({}, tx)).filter((p) =>
        p.slug.startsWith(`test-${id}`),
      );
      expect(list.map((p) => p.slug).sort()).toEqual([
        `test-${id}-live`,
        `test-${id}-soldout`,
      ]);
      const live = list.find((p) => p.slug.endsWith("-live"))!;
      expect(live.prices.sort()).toEqual([2800, 3200]);
      expect(live.soldOut).toBe(false);
      expect(list.find((p) => p.slug.endsWith("-soldout"))!.soldOut).toBe(true);
    });
  });

  it("ignores inactive variants and treats fully held stock as sold out", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const { variants: rows } = await insertProduct(tx, id, {
        variants: [
          { color: "Black", size: "S", priceCents: 1000, stock: 2 },
          { color: "Black", size: "M", priceCents: 9000, stock: 9, active: false },
        ],
      });
      await tx.insert(stockHolds).values({
        variantId: rows[0].id,
        quantity: 2,
        expiresAt: new Date(Date.now() + 60_000),
      });

      const card = (await getActiveProducts({}, tx)).find((p) => p.slug === `test-${id}`)!;
      expect(card.prices).toEqual([1000]);
      expect(card.soldOut).toBe(true);

      const detail = (await getProductBySlug(`test-${id}`, tx))!;
      expect(detail.variants).toHaveLength(1);
      expect(detail.variants[0].available).toBe(0);
    });
  });

  it("returns product detail with ordered images and per-variant availability", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const { product, variants: rows } = await insertProduct(tx, id, {
        variants: [
          { color: "Black", size: "S", priceCents: 1000, stock: 4 },
          { color: "White", size: "S", priceCents: 1000, stock: 0 },
        ],
      });
      await tx
        .insert(images)
        .values([
          imageValues(product.id, rows[1].id, 1),
          imageValues(product.id, null, 0),
        ]);

      const detail = (await getProductBySlug(`test-${id}`, tx))!;
      expect(detail.name).toBe(`Test ${id}`);
      expect(detail.variants.map((v) => [v.color, v.available])).toEqual([
        ["Black", 4],
        ["White", 0],
      ]);
      expect(detail.images.map((i) => i.variantId)).toEqual([null, rows[1].id]);
    });
  });

  it("returns null for unknown, draft and archived products", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      await insertProduct(tx, `${id}-d`, { status: "draft", variants: v });
      await insertProduct(tx, `${id}-a`, { status: "archived", variants: v });
      expect(await getProductBySlug(`test-${id}-d`, tx)).toBeNull();
      expect(await getProductBySlug(`test-${id}-a`, tx)).toBeNull();
      expect(await getProductBySlug(`test-${id}-missing`, tx)).toBeNull();
    });
  });

  it("lists collections and their active products in position order", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      const first = await insertProduct(tx, `${id}-1`, { variants: v });
      const second = await insertProduct(tx, `${id}-2`, { variants: v });
      const draft = await insertProduct(tx, `${id}-3`, { status: "draft", variants: v });
      const [collection] = await tx
        .insert(collections)
        .values({ slug: `test-${id}`, name: `Collection ${id}` })
        .returning();
      await tx.insert(productCollections).values([
        { productId: first.product.id, collectionId: collection.id, position: 2 },
        { productId: second.product.id, collectionId: collection.id, position: 1 },
        { productId: draft.product.id, collectionId: collection.id, position: 0 },
      ]);

      expect((await getCollectionBySlug(`test-${id}`, tx))?.id).toBe(collection.id);
      expect(await getCollectionBySlug(`test-${id}-nope`, tx)).toBeNull();
      expect((await getCollections(tx)).map((c) => c.slug)).toContain(`test-${id}`);

      const list = await getProductsInCollection(collection.id, tx);
      expect(list.map((p) => p.slug)).toEqual([`test-${id}-2`, `test-${id}-1`]);
    });
  });

  it("includes only active products in sitemap entries", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      await insertProduct(tx, `${id}-live`, { variants: v });
      await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
      const entries = await getSitemapEntries(tx);
      const slugs = entries.products.map((p) => p.slug);
      expect(slugs).toContain(`test-${id}-live`);
      expect(slugs).not.toContain(`test-${id}-draft`);
    });
  });
});
