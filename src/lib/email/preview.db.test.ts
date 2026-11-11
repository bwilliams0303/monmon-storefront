import { afterAll, describe, expect, it } from "vitest";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orderItems, orders, type Db } from "@/lib/db";
import { newestOrderView } from "./preview";

const { pool, inRollback } = createTestDb();
afterAll(() => pool.end());

async function newOrder(tx: TestTx, createdAt: Date) {
  const [order] = await tx
    .insert(orders)
    .values({
      stripeCheckoutSessionId: `cs_test_${tag()}`,
      email: "buyer@example.com",
      subtotalCents: 2800,
      totalCents: 2800,
      createdAt,
    })
    .returning();
  return order;
}

describe.skipIf(!databaseUrl)("newestOrderView (database)", () => {
  it("returns the latest-created order with its items", async () => {
    await inRollback(async (tx) => {
      const future = Date.now() + 10 * 365 * 24 * 3600 * 1000;
      await newOrder(tx, new Date(future));
      const newest = await newOrder(tx, new Date(future + 60_000));
      await tx.insert(orderItems).values({
        orderId: newest.id,
        variantId: null,
        productName: "Tee",
        variantLabel: "Navy / M",
        sku: `SKU-${tag()}`,
        unitPriceCents: 2800,
        quantity: 1,
      });
      const view = await newestOrderView(tx as unknown as Db);
      expect(view?.order.id).toBe(newest.id);
      expect(view?.items.map((i) => i.productName)).toEqual(["Tee"]);
    });
  });

  it("breaks a created-at tie with the higher id", async () => {
    await inRollback(async (tx) => {
      const at = new Date(Date.now() + 20 * 365 * 24 * 3600 * 1000);
      await newOrder(tx, at);
      const second = await newOrder(tx, at);
      const view = await newestOrderView(tx as unknown as Db);
      expect(view?.order.id).toBe(second.id);
    });
  });
});
