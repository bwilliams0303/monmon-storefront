import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, databaseUrl } from "@/lib/catalog/test-db";
import { packagePresets, type Db } from "@/lib/db";
import { createPackage, deletePackage, listPackages, updatePackage } from "./packages";

const input = { lengthIn: 10, widthIn: 8, heightIn: 4, weightOz: 12, maxContentsOz: null };

// Every test runs in a transaction that is rolled back, so no presets are left behind.
describe.skipIf(!databaseUrl)("package presets (integration)", () => {
  const { pool, db, inRollback } = createTestDb();
  afterAll(() => pool.end());

  it("saves the empty weight and 'holds up to' separately, and lists presets by name", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const rated = await createPackage(t, { ...input, name: "zz Rated mailer", maxContentsOz: 64.5 });
      const unrated = await createPackage(t, { ...input, name: "zz Plain box" });
      expect(rated).toMatchObject({ weightOz: 12, maxContentsOz: 64.5 });
      expect(unrated.maxContentsOz).toBeNull();

      const names = (await listPackages(t)).map((p) => p.name);
      expect(names.indexOf("zz Plain box")).toBeLessThan(names.indexOf("zz Rated mailer"));
    });
  });

  it("updates 'holds up to' (including clearing it) and deletes presets, reporting a missing one", async () => {
    await inRollback(async (tx) => {
      const t = tx as unknown as Db;
      const created = await createPackage(t, { ...input, name: "Mailer", maxContentsOz: 32 });
      expect(await updatePackage(t, created.id, { ...input, name: "Mailer XL", weightOz: 20.5, maxContentsOz: 96 })).toBe(true);
      const [saved] = await t.select().from(packagePresets).where(eq(packagePresets.id, created.id));
      expect(saved).toMatchObject({ name: "Mailer XL", weightOz: 20.5, maxContentsOz: 96 });

      expect(await updatePackage(t, created.id, { ...input, name: "Mailer XL", maxContentsOz: null })).toBe(true);
      const [cleared] = await t.select().from(packagePresets).where(eq(packagePresets.id, created.id));
      expect(cleared.maxContentsOz).toBeNull();

      await deletePackage(t, created.id);
      expect(await updatePackage(t, created.id, { ...input, name: "Gone" })).toBe(false);
    });
  });

  it("rejects non-positive sizes and holds-up-to at the database level", async () => {
    await expect(
      db.insert(packagePresets).values({ name: "bad", lengthIn: 0, widthIn: 1, heightIn: 1, weightOz: 1 }),
    ).rejects.toThrow();
    await expect(
      db.insert(packagePresets).values({ name: "bad", lengthIn: 1, widthIn: 1, heightIn: 1, weightOz: 1, maxContentsOz: 0 }),
    ).rejects.toThrow();
  });
});
