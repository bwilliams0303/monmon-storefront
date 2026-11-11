import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orderItems, orders, packagePresets, type Db } from "@/lib/db";
import { OVERSOLD_REASON_PREFIX } from "@/lib/orders/create";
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

  it("says whether the customer could still cancel, by the same rule as the cancel itself", async () => {
    await inRollback(async (tx) => {
      const { order, t } = await setup(tx);
      const minutesAgo = (m: number) => new Date(Date.now() - m * 60 * 1000);
      const open = await order({ createdAt: minutesAgo(10) });
      const onHold = await order({ createdAt: minutesAgo(10), fulfillmentStatus: "on_hold" });
      const labelInProgress = await order({ createdAt: minutesAgo(10), labelClaimedAt: new Date() });
      const oversold = await order({
        createdAt: minutesAgo(10),
        needsAttention: true,
        attentionReason: `${OVERSOLD_REASON_PREFIX} sold out`,
      });
      const otherAttention = await order({
        createdAt: minutesAgo(10),
        needsAttention: true,
        attentionReason: "Something else",
      });
      const freshCancelClaim = await order({ createdAt: minutesAgo(10), cancelClaimedAt: new Date() });
      const staleCancelClaim = await order({ createdAt: minutesAgo(10), cancelClaimedAt: minutesAgo(30) });
      const tooLate = await order({ createdAt: minutesAgo(24 * 60) });
      const shipped = await order({ createdAt: minutesAgo(10), fulfillmentStatus: "shipped" });
      const labelBought = await order({ createdAt: minutesAgo(10), shippoTransactionId: `tx_${tag()}` });

      // These orders have real dates, so orders other test files commit meanwhile can push them
      // off page 1: read every page.
      const rows: Awaited<ReturnType<typeof listOrders>>["rows"] = [];
      for (let page = 1; ; page++) {
        const result = await listOrders(t, "all", page);
        rows.push(...result.rows);
        if (!result.hasNext) break;
      }
      const can = (id: number) => rows.find((row) => row.id === id)?.customerCanCancel;

      expect(can(open.id)).toBe(true);
      expect(can(onHold.id)).toBe(true);
      expect(can(otherAttention.id)).toBe(true);
      expect(can(staleCancelClaim.id)).toBe(true);
      expect(can(labelInProgress.id)).toBe(false);
      expect(can(oversold.id)).toBe(false);
      expect(can(freshCancelClaim.id)).toBe(false);
      expect(can(tooLate.id)).toBe(false);
      expect(can(shipped.id)).toBe(false);
      expect(can(labelBought.id)).toBe(false);
    });
  });
});
