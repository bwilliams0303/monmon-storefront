import { and, eq, gt, sql, sum } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { afterAll, describe, expect, it } from "vitest";
import { createPool } from "./connect";
import * as schema from "./schema";

const { orders, products, stockHolds, variants } = schema;

// Integration tests: run only when a database is available (e.g. `npm run db:up`
// + `npm run db:migrate`, then DATABASE_URL=postgres://postgres:postgres@localhost:5432/monmon).
const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("database (integration)", () => {
  const pool = createPool(databaseUrl ?? "postgres://unused@localhost/unused");
  const db = drizzle({ client: pool, schema });
  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  afterAll(() => pool.end());

  class Rollback extends Error {}

  /** Runs `fn` in a transaction that is always rolled back, so tests leave no data behind. */
  async function inRollback(fn: (tx: Tx) => Promise<void>) {
    await expect(
      db.transaction(async (tx) => {
        await fn(tx);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  }

  async function insertVariant(tx: Tx, stock: number) {
    const tag = crypto.randomUUID();
    const [product] = await tx
      .insert(products)
      .values({ slug: `test-${tag}`, name: "Test product" })
      .returning();
    const [variant] = await tx
      .insert(variants)
      .values({
        productId: product.id,
        sku: `TEST-${tag}`,
        size: "M",
        color: "Black",
        priceCents: 1000,
        stock,
      })
      .returning();
    return variant;
  }

  /** available = stock - sum(quantity of active, unexpired holds) */
  async function available(tx: Tx, variantId: number) {
    const [row] = await tx
      .select({
        stock: variants.stock,
        held: sum(stockHolds.quantity).mapWith(Number),
      })
      .from(variants)
      .leftJoin(
        stockHolds,
        and(
          eq(stockHolds.variantId, variants.id),
          eq(stockHolds.status, "active"),
          gt(stockHolds.expiresAt, sql`now()`),
        ),
      )
      .where(eq(variants.id, variantId))
      .groupBy(variants.id);
    return row.stock - (row.held ?? 0);
  }

  it("has migrations applied", async () => {
    const { rows } = await pool.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const names = rows.map((r) => r.table_name);
    for (const table of [
      "products",
      "variants",
      "images",
      "collections",
      "product_collections",
      "customers",
      "orders",
      "order_items",
      "reviews",
      "discount_codes",
      "stock_holds",
    ]) {
      expect(names).toContain(table);
    }
  });

  it("inserts a product with a variant and applies defaults", async () => {
    await inRollback(async (tx) => {
      const variant = await insertVariant(tx, 5);
      expect(variant.active).toBe(true);
      expect(variant.stock).toBe(5);
    });
  });

  it("rejects negative stock", async () => {
    await inRollback(async (tx) => {
      const variant = await insertVariant(tx, 1);
      await expect(
        tx
          .update(variants)
          .set({ stock: -1 })
          .where(eq(variants.id, variant.id)),
      ).rejects.toThrow();
    });
  });

  it("enforces a unique Stripe checkout session id on orders", async () => {
    await inRollback(async (tx) => {
      const order = {
        stripeCheckoutSessionId: `cs_test_${crypto.randomUUID()}`,
        email: "guest@example.com",
        subtotalCents: 1000,
        totalCents: 1000,
      };
      await tx.insert(orders).values(order);
      await expect(tx.insert(orders).values(order)).rejects.toThrow();
    });
  });

  it("computes availability as stock minus active, unexpired holds", async () => {
    await inRollback(async (tx) => {
      const variant = await insertVariant(tx, 10);
      const soon = new Date(Date.now() + 15 * 60_000);
      const past = new Date(Date.now() - 60_000);
      await tx.insert(stockHolds).values([
        { variantId: variant.id, quantity: 2, expiresAt: soon },
        { variantId: variant.id, quantity: 3, expiresAt: soon },
        // Expired hold: no longer counts.
        { variantId: variant.id, quantity: 4, expiresAt: past },
        // Converted hold: stock was already decremented, must not count.
        {
          variantId: variant.id,
          quantity: 1,
          expiresAt: soon,
          status: "converted",
        },
      ]);
      expect(await available(tx, variant.id)).toBe(5);
    });
  });
});
