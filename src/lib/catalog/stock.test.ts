import { afterAll, describe, expect, it } from "vitest";
import { inArray, like, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { Db } from "@/lib/db";
import { createTestDb, databaseUrl, products, tag, variants } from "./test-db";
import { restockVariants } from "./stock";

describe.skipIf(!databaseUrl)("restockVariants (integration)", () => {
  const { pool, db } = createTestDb();
  const run = tag();
  const slugPrefix = `test-stock-${run}`;
  let counter = 0;

  afterAll(async () => {
    await db.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  async function makeVariants(count: number, stock: number) {
    const n = ++counter;
    const [product] = await db
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Stock test ${n}`, status: "active" })
      .returning();
    return db
      .insert(variants)
      .values(
        Array.from({ length: count }, (_, i) => ({
          productId: product.id,
          sku: `STK-${run}-${n}-${i}`,
          size: "M",
          color: "Black",
          priceCents: 2500,
          stock,
        })),
      )
      .returning();
  }

  const stocks = async (ids: number[]) =>
    new Map(
      (await db.select({ id: variants.id, stock: variants.stock }).from(variants).where(inArray(variants.id, ids))).map(
        (row) => [row.id, row.stock],
      ),
    );

  it("adds quantities up per variant, skips deleted variants and leaves others alone", async () => {
    const [a, b, untouched] = await makeVariants(3, 5);
    await restockVariants(db as unknown as Db, [
      { variantId: a.id, quantity: 2 },
      { variantId: null, quantity: 9 },
      { variantId: b.id, quantity: 1 },
      { variantId: a.id, quantity: 3 },
      { variantId: b.id, quantity: 0 },
    ]);
    const after = await stocks([a.id, b.id, untouched.id]);
    expect(after.get(a.id)).toBe(10);
    expect(after.get(b.id)).toBe(6);
    expect(after.get(untouched.id)).toBe(5);
  });

  it("does nothing for no lines or only deleted variants", async () => {
    const [a] = await makeVariants(1, 4);
    await restockVariants(db as unknown as Db, []);
    await restockVariants(db as unknown as Db, [{ variantId: null, quantity: 3 }]);
    expect((await stocks([a.id])).get(a.id)).toBe(4);
  });

  it("updates variants smallest id first, whatever order the lines come in", async () => {
    const [a, b, c] = await makeVariants(3, 0);
    // Wraps the real transaction object and records the variant id of each UPDATE, in call order.
    const updated: number[] = [];
    const spy = {
      update: (table: typeof variants) => {
        const set = db.update(table).set;
        return {
          set: (values: Parameters<typeof set>[0]) => {
            const query = set.call(db.update(table), values);
            return {
              where: (condition: SQL) => {
                updated.push(Number(new PgDialect().sqlToQuery(condition).params[0]));
                return query.where(condition);
              },
            };
          },
        };
      },
    } as unknown as Db;
    await restockVariants(spy, [
      { variantId: c.id, quantity: 1 },
      { variantId: a.id, quantity: 1 },
      { variantId: b.id, quantity: 1 },
      { variantId: a.id, quantity: 1 },
    ]);
    expect(updated).toEqual([a.id, b.id, c.id].sort((x, y) => x - y));
    const after = await stocks([a.id, b.id, c.id]);
    expect([a.id, b.id, c.id].map((id) => after.get(id))).toEqual([2, 1, 1]);
  });
});
