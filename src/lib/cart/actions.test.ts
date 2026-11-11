import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import {
  collections,
  createTestDb,
  databaseUrl,
  productCollections,
  products,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import type { CartLine } from "./cookie";

let cart: CartLine[] = [];
const holder = vi.hoisted(() => ({ db: undefined as unknown }));

// getDb() would demand the whole production environment; hand the code the rollback-free test database.
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => holder.db,
}));

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("./store", () => ({
  readCart: async () => cart,
  writeCart: async (lines: CartLine[]) => {
    cart = [...lines];
  },
  readFreeBandanaVariant: async () => undefined,
  writeFreeBandanaVariant: async () => {},
  clearFreeBandanaVariant: async () => {},
}));

import { addBandanaAction } from "./actions";

describe.skipIf(!databaseUrl)("addBandanaAction (integration)", () => {
  const { pool, db } = createTestDb();
  holder.db = db;
  const run = tag();
  const slugPrefix = `test-addbandana-${run}`;
  let counter = 0;

  beforeEach(() => {
    cart = [];
  });

  afterAll(async () => {
    await db.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  async function make(cut: "women" | "dog") {
    const n = ++counter;
    const [product] = await db
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Add bandana test ${n}`, status: "active" })
      .returning();
    const [row] = await db.select().from(collections).where(eq(collections.slug, cut));
    await db.insert(productCollections).values({ productId: product.id, collectionId: row.id });
    const [variant] = await db
      .insert(variants)
      .values({
        productId: product.id,
        sku: `ADB-${run}-${n}`,
        size: "One size",
        color: `Print ${n}`,
        priceCents: 1800,
        stock: 10,
      })
      .returning();
    return variant;
  }

  const form = (variantId: number) => {
    const data = new FormData();
    data.set("variantId", String(variantId));
    return data;
  };

  it("adds one bandana, and a second click or tab leaves the quantity at 1", async () => {
    const bandana = await make("dog");
    await addBandanaAction(form(bandana.id));
    await addBandanaAction(form(bandana.id));
    expect(cart).toEqual([{ variantId: bandana.id, quantity: 1 }]);
  });

  it("refuses a second bandana while the cart already has one", async () => {
    const first = await make("dog");
    const second = await make("dog");
    await addBandanaAction(form(first.id));
    await addBandanaAction(form(second.id));
    expect(cart).toEqual([{ variantId: first.id, quantity: 1 }]);
  });

  it("refuses a variant that is not one of the bandana options", async () => {
    const set = await make("women");
    await addBandanaAction(form(set.id));
    expect(cart).toEqual([]);
  });
});
