import { afterAll, describe, expect, it } from "vitest";
import { availableUnits, getVariantAvailability } from "./availability";
import {
  createTestDb,
  databaseUrl,
  products,
  stockHolds,
  tag,
  variants,
  type TestTx,
} from "./test-db";

describe("availableUnits", () => {
  it("subtracts held units from stock", () => {
    expect(availableUnits(10, 3)).toBe(7);
  });

  it("never goes below zero", () => {
    expect(availableUnits(2, 5)).toBe(0);
    expect(availableUnits(0, 0)).toBe(0);
  });
});

describe("getVariantAvailability (no database)", () => {
  it("returns an empty map for no ids without querying", async () => {
    const map = await getVariantAvailability([]);
    expect(map.size).toBe(0);
  });
});

describe.skipIf(!databaseUrl)("getVariantAvailability (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function insertVariant(tx: TestTx, stock: number) {
    const id = tag();
    const [product] = await tx
      .insert(products)
      .values({ slug: `test-${id}`, name: "Test product" })
      .returning();
    const [variant] = await tx
      .insert(variants)
      .values({
        productId: product.id,
        sku: `TEST-${id}`,
        size: "M",
        color: "Black",
        priceCents: 1000,
        stock,
      })
      .returning();
    return variant;
  }

  const inFuture = () => new Date(Date.now() + 15 * 60_000);
  const inPast = () => new Date(Date.now() - 60_000);

  it("counts only active, unexpired holds", async () => {
    await inRollback(async (tx) => {
      const variant = await insertVariant(tx, 10);
      await tx.insert(stockHolds).values([
        { variantId: variant.id, quantity: 2, expiresAt: inFuture() },
        { variantId: variant.id, quantity: 3, expiresAt: inFuture() },
        { variantId: variant.id, quantity: 4, expiresAt: inPast() },
        { variantId: variant.id, quantity: 1, expiresAt: inFuture(), status: "converted" },
        { variantId: variant.id, quantity: 1, expiresAt: inFuture(), status: "released" },
      ]);
      const map = await getVariantAvailability([variant.id], tx);
      expect(map.get(variant.id)).toBe(5);
    });
  });

  it("never reports below zero", async () => {
    await inRollback(async (tx) => {
      const variant = await insertVariant(tx, 1);
      await tx
        .insert(stockHolds)
        .values({ variantId: variant.id, quantity: 4, expiresAt: inFuture() });
      const map = await getVariantAvailability([variant.id], tx);
      expect(map.get(variant.id)).toBe(0);
    });
  });

  it("handles several variants at once, with and without holds", async () => {
    await inRollback(async (tx) => {
      const a = await insertVariant(tx, 5);
      const b = await insertVariant(tx, 7);
      await tx
        .insert(stockHolds)
        .values({ variantId: a.id, quantity: 2, expiresAt: inFuture() });
      const map = await getVariantAvailability([a.id, b.id, b.id, 999_999_999], tx);
      expect(map.get(a.id)).toBe(3);
      expect(map.get(b.id)).toBe(7);
      expect(map.has(999_999_999)).toBe(false);
    });
  });
});
