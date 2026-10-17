import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orderItems, orders, packagePresets, type Db } from "@/lib/db";
import { listOrders } from "./queries";

// Rolled back after each test. The package table is emptied inside the transaction
// (under a lock) so the set of packages is known; nothing outside it changes.
describe.skipIf(!databaseUrl)("orders list query (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function setup(tx: TestTx) {
    await tx.execute(sql`lock table package_presets in exclusive mode`);
    await tx.delete(packagePresets);
    const [small, large] = await tx
      .insert(packagePresets)
      .values([
        // 160 in3 (136 usable), 8 oz empty, holds up to 16 oz of items.
        { name: "Small mailer", lengthIn: 10, widthIn: 8, heightIn: 2, weightOz: 8, maxContentsOz: 16 },
        // 1008 in3 (856.8 usable), 20 oz empty, no weight cap.
        { name: "Large box", lengthIn: 14, widthIn: 12, heightIn: 6, weightOz: 20 },
      ])
      .returning();
    let future = Date.now() + 10 * 365 * 24 * 3600 * 1000;
    const order = async (
      values: Partial<typeof orders.$inferInsert> = {},
      units: number[] = [],
      weightOz: number | null = 5,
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
          weightOz,
          // Each unit is folded 5 x 4 x 1 (20 in3); unknown along with the weight when it is null.
          lengthIn: weightOz === null ? null : 5,
          widthIn: weightOz === null ? null : 4,
          heightIn: weightOz === null ? null : 1,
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
        // 3 units x 5 oz = 15 oz fits the small mailer (holds 16): 15 + 8 + 1.
        shipment: { ok: true, preset: { id: small.id }, weightOz: 24, packageChosen: false },
      });
      expect(byId.get(picked.id)).toMatchObject({
        itemCount: 0,
        shippingRateName: null,
        hasLabel: true,
        packagePresetId: large.id,
        // No items: contents 0 oz, so just the chosen package + 1 oz.
        shipment: { ok: true, preset: { id: large.id }, weightOz: 21, packageChosen: true },
      });
    });
  });

  it("works out each order's package and weight, with overrides", async () => {
    await inRollback(async (tx) => {
      const { small, large, order, t } = await setup(tx);
      // 4 x 5 oz = 20 oz: too much for the small mailer, so the large box (20 + 20 + 1).
      const recommended = await order({}, [4]);
      const chosen = await order({ packagePresetId: large.id }, [1]); // 5 + 20 + 1
      const scale = await order({ actualWeightOz: 33.5 }, [4]);
      const tooBig = await order({}, [50]); // 1000 in3 is more than the large box takes
      const unknown = await order({}, [1], null);
      const chosenUnknown = await order({ packagePresetId: small.id, actualWeightOz: 10 }, [1], null);

      const { rows } = await listOrders(t, "all", 1);
      const shipment = (id: number) => rows.find((row) => row.id === id)!.shipment;

      expect(shipment(recommended.id)).toMatchObject({ ok: true, preset: { id: large.id }, weightOz: 41 });
      expect(shipment(chosen.id)).toMatchObject({ ok: true, preset: { id: large.id }, weightOz: 26 });
      expect(shipment(scale.id)).toMatchObject({ ok: true, preset: { id: large.id }, weightOz: 33.5, weightFromScale: true });
      expect(shipment(tooBig.id)).toMatchObject({ ok: false, problem: "needs_splitting" });
      expect(shipment(unknown.id)).toMatchObject({ ok: false, problem: "missing_measurements" });
      expect(shipment(chosenUnknown.id)).toMatchObject({ ok: true, preset: { id: small.id }, weightOz: 10 });
    });
  });

  it("uses the weight saved on the order, then the variant's current weight", async () => {
    await inRollback(async (tx) => {
      const { small, order, t } = await setup(tx);
      const { products, variants } = await import("@/lib/db");
      const [product] = await tx
        .insert(products)
        .values({ slug: `p-${tag()}`, name: "Tee", description: "", status: "draft" })
        .returning();
      const [variant] = await tx
        .insert(variants)
        .values({ productId: product.id, sku: `W-${tag()}`, size: "M", color: "Black", priceCents: 100, weightOz: 14, lengthIn: 5, widthIn: 4, heightIn: 1 })
        .returning();
      const saved = await order({}, [], null);
      const older = await order({}, [], null);
      await tx.insert(orderItems).values([
        { orderId: saved.id, variantId: variant.id, productName: "Tee", variantLabel: "M", sku: "A", unitPriceCents: 100, quantity: 1, weightOz: 6, lengthIn: 5, widthIn: 4, heightIn: 1 },
        { orderId: older.id, variantId: variant.id, productName: "Tee", variantLabel: "M", sku: "B", unitPriceCents: 100, quantity: 1 },
      ]);

      // The variant was later edited to 30 oz and a huge folded size.
      await tx
        .update(variants)
        .set({ weightOz: 30, lengthIn: 30, widthIn: 30, heightIn: 30 })
        .where(eq(variants.id, variant.id));

      const { rows } = await listOrders(t, "all", 1);
      const shipment = (id: number) => rows.find((row) => row.id === id)!.shipment;
      // Saved 6 oz and 5 x 4 x 1: small mailer, 6 + 8 + 1, whatever the variant says now.
      expect(shipment(saved.id)).toMatchObject({ ok: true, preset: { id: small.id }, weightOz: 15 });
      // An older order with nothing saved uses today's measurements: 30 x 30 x 30 fits nothing.
      expect(shipment(older.id)).toMatchObject({ ok: false, problem: "needs_splitting" });
    });
  });

  it("has no package when no presets exist", async () => {
    await inRollback(async (tx) => {
      const { order, t } = await setup(tx);
      await tx.delete(packagePresets);
      const o = await order({}, [1]);
      const { rows } = await listOrders(t, "all", 1);
      expect(rows.find((row) => row.id === o.id)!.shipment).toMatchObject({ ok: false, problem: "no_packages" });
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
