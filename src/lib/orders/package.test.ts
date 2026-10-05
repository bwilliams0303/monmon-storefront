import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { orders, packagePresets, type Db, type PackagePreset } from "@/lib/db";
import { effectivePackage, setOrderPackage } from "./package";
import type { FulfillmentStatus } from "./status";

const preset = (id: number, isDefault = false): PackagePreset => ({
  id,
  name: `P${id}`,
  lengthIn: 1,
  widthIn: 1,
  heightIn: 1,
  weightOz: 1,
  isDefault,
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe("effectivePackage", () => {
  const presets = [preset(1), preset(2, true), preset(3)];

  it("uses the order's package when it exists", () => {
    expect(effectivePackage({ packagePresetId: 3 }, presets)?.id).toBe(3);
  });

  it("resolves null to the default preset", () => {
    expect(effectivePackage({ packagePresetId: null }, presets)?.id).toBe(2);
  });

  it("falls back to the default when the saved package is gone from the list", () => {
    expect(effectivePackage({ packagePresetId: 99 }, presets)?.id).toBe(2);
  });

  it("falls back to the first preset when none is the default, and to null when there are none", () => {
    expect(effectivePackage({ packagePresetId: null }, [preset(5), preset(6)])?.id).toBe(5);
    expect(effectivePackage({ packagePresetId: null }, [])).toBeNull();
  });
});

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
