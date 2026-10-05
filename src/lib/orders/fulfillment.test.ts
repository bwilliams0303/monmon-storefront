import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orders, type Db } from "@/lib/db";
import { setFulfillmentStatus } from "./fulfillment";
import type { FulfillmentStatus, PaymentStatus } from "./status";

describe.skipIf(!databaseUrl)("setFulfillmentStatus (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function seed(
    tx: TestTx,
    fulfillmentStatus: FulfillmentStatus,
    paymentStatus: PaymentStatus = "paid",
    extra: Partial<typeof orders.$inferInsert> = {},
  ) {
    const [order] = await tx
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_ful_${tag()}`,
        email: "buyer@example.com",
        subtotalCents: 100,
        totalCents: 100,
        fulfillmentStatus,
        paymentStatus,
        ...extra,
      })
      .returning();
    return order;
  }
  const reload = async (t: Db, id: number) =>
    (await t.select().from(orders).where(eq(orders.id, id)))[0];

  it("moves orders between unfulfilled and on hold", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");
      expect(await setFulfillmentStatus(t, [a.id], "on_hold")).toEqual([{ orderId: a.id, ok: true }]);
      expect((await reload(t, a.id)).fulfillmentStatus).toBe("on_hold");
      expect(await setFulfillmentStatus(t, [a.id], "unfulfilled")).toEqual([{ orderId: a.id, ok: true }]);
      expect((await reload(t, a.id)).fulfillmentStatus).toBe("unfulfilled");
    });
  });

  it("marks shipped without a label (sets shipped_at), and back to unfulfilled clears it", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "on_hold");
      expect((await setFulfillmentStatus(t, [a.id], "shipped"))[0].ok).toBe(true);
      const shipped = await reload(t, a.id);
      expect(shipped).toMatchObject({ fulfillmentStatus: "shipped", trackingNumber: null });
      expect(shipped.shippedAt).toBeInstanceOf(Date);

      expect((await setFulfillmentStatus(t, [a.id], "unfulfilled"))[0].ok).toBe(true);
      expect(await reload(t, a.id)).toMatchObject({ fulfillmentStatus: "unfulfilled", shippedAt: null });
    });
  });

  it("reports each order separately and changes only the allowed ones", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const refunded = await seed(tx, "unfulfilled", "refunded");
      const paid = await seed(tx, "unfulfilled", "paid");
      const bought = await seed(tx, "shipped", "paid", { shippoTransactionId: `tx_${tag()}` });
      const canceled = await seed(tx, "canceled", "refunded");

      // Cancel: only the refunded, unfulfilled order may.
      const results = await setFulfillmentStatus(t, [refunded.id, paid.id, bought.id, canceled.id, 2_000_000_000], "canceled");

      expect(results.map((r) => r.ok)).toEqual([true, false, false, false, false]);
      expect((await reload(t, refunded.id)).fulfillmentStatus).toBe("canceled");
      expect((await reload(t, paid.id)).fulfillmentStatus).toBe("unfulfilled");

      // A shipped order with a purchased label cannot go back to unfulfilled.
      const back = await setFulfillmentStatus(t, [bought.id], "unfulfilled");
      expect(back[0]).toMatchObject({ ok: false });
      expect((await reload(t, bought.id)).fulfillmentStatus).toBe("shipped");
    });
  });

  it("rejects malformed input", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      await expect(setFulfillmentStatus(t, [], "on_hold")).rejects.toThrow();
      await expect(setFulfillmentStatus(t, [1], "paid" as FulfillmentStatus)).rejects.toThrow();
    });
  });
});
