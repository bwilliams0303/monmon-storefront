import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDb, databaseUrl } from "@/lib/catalog/test-db";
import { packagePresets, type Db } from "@/lib/db";
import { createPackage, deletePackage, listPackages, setDefaultPackage, updatePackage } from "./packages";

const input = { lengthIn: 10, widthIn: 8, heightIn: 4, weightOz: 12, isDefault: false };

// Every test runs in a transaction that is rolled back, so no presets are left behind.
describe.skipIf(!databaseUrl)("package presets (integration)", () => {
  const { pool, db, inRollback } = createTestDb();
  afterAll(() => pool.end());

  /** Empties the table for this transaction; the lock keeps other test files from inserting presets meanwhile. */
  const startEmpty = async (t: Db) => {
    await t.execute(sql`lock table package_presets in exclusive mode`);
    await t.delete(packagePresets);
  };

  const defaults = (tx: Db) =>
    tx.select().from(packagePresets).where(eq(packagePresets.isDefault, true));

  it("makes the first preset the default", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      await startEmpty(t);
      const first = await createPackage(t, { ...input, name: "First" });
      const second = await createPackage(t, { ...input, name: "Second" });
      expect(first.isDefault).toBe(true);
      expect(second.isDefault).toBe(false);
      expect((await defaults(t)).map((p) => p.name)).toEqual(["First"]);
    });
  });

  it("keeps a single default when another preset is made or set as default", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      await startEmpty(t);
      const a = await createPackage(t, { ...input, name: "A" });
      const b = await createPackage(t, { ...input, name: "B", isDefault: true });
      expect((await defaults(t)).map((p) => p.name)).toEqual(["B"]);

      await setDefaultPackage(t, a.id);
      expect((await defaults(t)).map((p) => p.name)).toEqual(["A"]);

      await updatePackage(t, b.id, { ...input, name: "B2", isDefault: true });
      const rows = await listPackages(t);
      expect(rows.filter((p) => p.isDefault).map((p) => p.name)).toEqual(["B2"]);
      expect(rows[0].name).toBe("B2");
    });
  });

  it("updates and deletes presets, reporting a missing one", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const created = await createPackage(t, { ...input, name: "Mailer" });
      expect(await updatePackage(t, created.id, { ...input, name: "Mailer XL", weightOz: 20.5 })).toBe(true);
      const [saved] = await t.select().from(packagePresets).where(eq(packagePresets.id, created.id));
      expect(saved).toMatchObject({ name: "Mailer XL", weightOz: 20.5 });

      await deletePackage(t, created.id);
      expect(await updatePackage(t, created.id, { ...input, name: "Gone" })).toBe(false);
      expect(await setDefaultPackage(t, created.id)).toBe(false);
    });
  });

  it("rejects non-positive sizes at the database level", async () => {
    await expect(
      db.insert(packagePresets).values({ name: "bad", lengthIn: 0, widthIn: 1, heightIn: 1, weightOz: 1 }),
    ).rejects.toThrow();
  });

  it("refuses a second default at the database level", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      await startEmpty(t);
      await t.insert(packagePresets).values({ name: "x", lengthIn: 1, widthIn: 1, heightIn: 1, weightOz: 1, isDefault: true });
      await expect(
        t.transaction((inner) =>
          inner.insert(packagePresets).values({ name: "y", lengthIn: 1, widthIn: 1, heightIn: 1, weightOz: 1, isDefault: true }),
        ),
      ).rejects.toThrow();
    });
  });
});
