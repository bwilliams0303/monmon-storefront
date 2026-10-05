import { afterAll, describe, expect, it } from "vitest";
import { like } from "drizzle-orm";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orderItems, orders, type Db } from "@/lib/db";
import { loadOrdersForPrint } from "./load";

// Commits real rows (tagged), deleted again in afterAll.
describe.skipIf(!databaseUrl)("loadOrdersForPrint (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const prefix = `cs_test_print_${tag()}_`;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${prefix}%`));
    await pool.end();
  });

  async function makeOrder(n: number, items: { sku: string; quantity: number }[]) {
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${prefix}${n}`,
        email: "buyer@example.com",
        subtotalCents: 1000,
        totalCents: 1000,
        shippingAddress: { name: "Test Buyer", line1: "1 Main", city: "Orem", state: "UT", postalCode: "84057", country: "US" },
        labelUrl: n === 1 ? "https://deliver.goshippo.com/x.pdf" : null,
      })
      .returning();
    if (items.length) {
      await testDb.insert(orderItems).values(
        items.map((item) => ({
          orderId: order.id,
          productName: "Test Tee",
          variantLabel: "Black / M",
          unitPriceCents: 1000,
          ...item,
        })),
      );
    }
    return order;
  }

  it("returns the orders with their items in the requested order and skips unknown ids", async () => {
    const a = await makeOrder(1, [{ sku: "A-1", quantity: 2 }, { sku: "A-2", quantity: 1 }]);
    const b = await makeOrder(2, [{ sku: "B-1", quantity: 3 }]);
    const c = await makeOrder(3, []);

    const loaded = await loadOrdersForPrint(db, [c.id, 2_000_000_000, a.id, b.id]);
    expect(loaded.map((o) => o.id)).toEqual([c.id, a.id, b.id]);
    expect(loaded[0].items).toEqual([]);
    expect(loaded[1].items.map((i) => [i.sku, i.quantity])).toEqual([["A-1", 2], ["A-2", 1]]);
    expect(loaded[1].labelUrl).toBe("https://deliver.goshippo.com/x.pdf");
    expect(loaded[1].shippingAddress?.city).toBe("Orem");
    expect(loaded[2].items).toHaveLength(1);
    expect(loaded[2].fulfillmentStatus).toBe("unfulfilled");
  });

  it("returns nothing for no ids", async () => {
    expect(await loadOrdersForPrint(db, [])).toEqual([]);
  });
});
