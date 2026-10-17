import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orders, packagePresets, type Db } from "@/lib/db";
import { setOrderActualWeight, setOrderPackage } from "./package";
import type { FulfillmentStatus } from "./status";

describe.skipIf(!databaseUrl)("setOrderPackage (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function seed(tx: TestTx, status: FulfillmentStatus) {
    const [order] = await tx
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_pkg_${tag()}`,
        email: "buyer@example.com",
        subtotalCents: 100,
        totalCents: 100,
        fulfillmentStatus: status,
      })
      .returning();
    return order;
  }
  const makePreset = async (tx: TestTx) =>
    (
      await tx
        .insert(packagePresets)
        .values({ name: `pkg-${tag()}`, lengthIn: 5, widthIn: 5, heightIn: 5, weightOz: 5 })
        .returning()
    )[0];
  const packageOf = async (t: Db, id: number) =>
    (await t.select().from(orders).where(eq(orders.id, id)))[0].packagePresetId;

  it("saves the package on unfulfilled and on-hold orders, and clears it with null", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");
      const b = await seed(tx, "on_hold");
      const p = await makePreset(tx);

      expect(await setOrderPackage(t, [a.id, b.id], p.id)).toEqual([
        { orderId: a.id, ok: true },
        { orderId: b.id, ok: true },
      ]);
      expect(await packageOf(t, a.id)).toBe(p.id);
      expect(await packageOf(t, b.id)).toBe(p.id);

      expect(await setOrderPackage(t, [a.id], null)).toEqual([{ orderId: a.id, ok: true }]);
      expect(await packageOf(t, a.id)).toBeNull();
    });
  });

  it("refuses shipped, canceled and missing orders per order, still updating the rest", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const open = await seed(tx, "unfulfilled");
      const shipped = await seed(tx, "shipped");
      const canceled = await seed(tx, "canceled");
      const p = await makePreset(tx);

      const results = await setOrderPackage(t, [open.id, shipped.id, canceled.id, 2_000_000_000], p.id);

      expect(results[0]).toEqual({ orderId: open.id, ok: true });
      expect(results[1]).toMatchObject({ orderId: shipped.id, ok: false });
      expect(results[2]).toMatchObject({ orderId: canceled.id, ok: false });
      expect(results[3]).toMatchObject({ orderId: 2_000_000_000, ok: false });
      expect(await packageOf(t, open.id)).toBe(p.id);
      expect(await packageOf(t, shipped.id)).toBeNull();
      expect(await packageOf(t, canceled.id)).toBeNull();
    });
  });

  it("fails every order and writes nothing when the package does not exist", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");

      const results = await setOrderPackage(t, [a.id], 2_000_000_000);

      expect(results).toEqual([{ orderId: a.id, ok: false, error: "That package no longer exists." }]);
      expect(await packageOf(t, a.id)).toBeNull();
    });
  });

  it("rejects malformed input and de-duplicates ids", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");
      await expect(setOrderPackage(t, [], null)).rejects.toThrow();
      await expect(setOrderPackage(t, [0], null)).rejects.toThrow();
      await expect(setOrderPackage(t, [1.5], null)).rejects.toThrow();
      await expect(setOrderPackage(t, [a.id], 0)).rejects.toThrow();
      expect(await setOrderPackage(t, [a.id, a.id], null)).toHaveLength(1);
    });
  });

  it("sets the package to null when its preset is deleted", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");
      const p = await makePreset(tx);
      await setOrderPackage(t, [a.id], p.id);

      await tx.delete(packagePresets).where(eq(packagePresets.id, p.id));

      expect(await packageOf(t, a.id)).toBeNull();
    });
  });
});

describe.skipIf(!databaseUrl)("setOrderActualWeight (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function seed(tx: TestTx, status: FulfillmentStatus) {
    const [order] = await tx
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_wt_${tag()}`,
        email: "buyer@example.com",
        subtotalCents: 100,
        totalCents: 100,
        fulfillmentStatus: status,
      })
      .returning();
    return order;
  }
  const weightOf = async (t: Db, id: number) =>
    (await t.select().from(orders).where(eq(orders.id, id)))[0].actualWeightOz;

  it("saves the scale weight on unfulfilled and on-hold orders, decimals included, and clears it with null", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");
      const b = await seed(tx, "on_hold");

      expect(await setOrderActualWeight(t, a.id, 41.5)).toEqual({ orderId: a.id, ok: true });
      expect(await setOrderActualWeight(t, b.id, 12)).toEqual({ orderId: b.id, ok: true });
      expect(await weightOf(t, a.id)).toBe(41.5);
      expect(await weightOf(t, b.id)).toBe(12);

      expect(await setOrderActualWeight(t, a.id, null)).toEqual({ orderId: a.id, ok: true });
      expect(await weightOf(t, a.id)).toBeNull();
    });
  });

  it("refuses shipped, canceled and missing orders and leaves them alone", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const shipped = await seed(tx, "shipped");
      const canceled = await seed(tx, "canceled");

      expect(await setOrderActualWeight(t, shipped.id, 20)).toMatchObject({ ok: false });
      expect(await setOrderActualWeight(t, canceled.id, 20)).toMatchObject({ ok: false });
      expect(await setOrderActualWeight(t, 2_000_000_000, 20)).toEqual({
        orderId: 2_000_000_000,
        ok: false,
        error: "That order could not be found.",
      });
      expect(await weightOf(t, shipped.id)).toBeNull();
      expect(await weightOf(t, canceled.id)).toBeNull();
    });
  });

  it("rejects weights that are not from 0.1 to 2400 oz", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const a = await seed(tx, "unfulfilled");
      for (const bad of [0, -3, 0.01, 2401, Number.NaN]) {
        await expect(setOrderActualWeight(t, a.id, bad)).rejects.toThrow();
      }
      await expect(setOrderActualWeight(t, 0, 20)).rejects.toThrow();
      expect(await weightOf(t, a.id)).toBeNull();
    });
  });
});
