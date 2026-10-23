import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orderItems, orders, packagePresets, type Db } from "@/lib/db";
import { listOrders } from "./queries";

// Rolled back after each test. The package table is emptied inside the transaction
// (under a lock) so "the default package" is known; nothing outside it changes.
describe.skipIf(!databaseUrl)("orders list query (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function setup(tx: TestTx) {
    await tx.execute(sql`lock table package_presets in exclusive mode`);
    await tx.delete(packagePresets);
    const [small, large] = await tx
      .insert(packagePresets)
      .values([
        { name: "Small mailer", lengthIn: 10, widthIn: 8, heightIn: 2, weightOz: 8, isDefault: true },
        { name: "Large box", lengthIn: 14, widthIn: 12, heightIn: 6, weightOz: 20 },
      ])
      .returning();
    let future = Date.now() + 10 * 365 * 24 * 3600 * 1000;
    const order = async (
      values: Partial<typeof orders.$inferInsert> = {},
      units: number[] = [],
    ) => {
      const [row] = await tx
        .insert(orders)
        .values({
          stripeCheckoutSessionId: `cs_test_list_${tag()}`,
          email: "buyer@example.com",
          subtotalCents: 100,
          totalCents: 100,
          createdAt: new Date((future += 1000)),
          ...values,
        })
        .returning();
      for (const quantity of units) {
        await tx.insert(orderItems).values({
          orderId: row.id,
          productName: "Tee",
          variantLabel: "Black / M",
          sku: `L-${tag()}`,
          unitPriceCents: 100,
          quantity,
        });
      }
      return row;
    };
    return { small, large, order, t: tx as unknown as Db };
  }

  it("returns the columns the list shows", async () => {
    await inRollback(async (tx) => {
      const { small, large, order, t } = await setup(tx);
      const plain = await order({ shippingRateName: "Standard shipping", customerName: "Pat Doe" }, [2, 1]);
      const picked = await order({ packagePresetId: large.id, shippoTransactionId: `tx_${tag()}` });

      const { rows, presets } = await listOrders(t, "all", 1);
      const byId = new Map(rows.map((row) => [row.id, row]));

      expect(presets.map((p) => p.name).sort()).toEqual(["Large box", "Small mailer"]);
      expect(byId.get(plain.id)).toMatchObject({
        customerName: "Pat Doe",
        itemCount: 3,
        shippingRateName: "Standard shipping",
        totalCents: 100,
        paymentStatus: "paid",
        fulfillmentStatus: "unfulfilled",
        hasLabel: false,
        packagePresetId: null,
        packageId: small.id,
        packageName: "Small mailer",
      });
      expect(byId.get(picked.id)).toMatchObject({
        itemCount: 0,
        shippingRateName: null,
        hasLabel: true,
        packagePresetId: large.id,
        packageId: large.id,
        packageName: "Large box",
      });
    });
  });

  it("has no package name when no presets exist", async () => {
    await inRollback(async (tx) => {
      const { order, t } = await setup(tx);
      await tx.delete(packagePresets);
      const o = await order();
      const { rows } = await listOrders(t, "all", 1);
      expect(rows.find((row) => row.id === o.id)).toMatchObject({ packageId: null, packageName: null });
    });
  });

  it("filters by on hold, to ship, shipped, refunded and attention", async () => {
    await inRollback(async (tx) => {
      const { order, t } = await setup(tx);
      const open = await order();
      const hold = await order({ fulfillmentStatus: "on_hold" });
      const shipped = await order({ fulfillmentStatus: "shipped" });
      const refunded = await order({ paymentStatus: "refunded", fulfillmentStatus: "canceled" });
      const flagged = await order({ needsAttention: true });
      const all = [open, hold, shipped, refunded, flagged].map((o) => o.id);
      const idsFor = async (filter: Parameters<typeof listOrders>[1]) =>
        (await listOrders(t, filter, 1)).rows.map((row) => row.id).filter((id) => all.includes(id));

      expect((await idsFor("on-hold")).sort()).toEqual([hold.id]);
      expect((await idsFor("to-ship")).sort()).toEqual([open.id, flagged.id].sort());
      expect(await idsFor("shipped")).toEqual([shipped.id]);
      expect(await idsFor("refunded")).toEqual([refunded.id]);
      expect(await idsFor("attention")).toEqual([flagged.id]);
      expect((await idsFor("all")).length).toBe(5);
    });
  });
});
