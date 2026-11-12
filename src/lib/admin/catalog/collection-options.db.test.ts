import { afterAll, describe, expect, it } from "vitest";
import { createTestDb, databaseUrl, tag, type TestTx } from "@/lib/catalog/test-db";
import { collections, type Db } from "@/lib/db";
import { listCollectionOptions } from "./collections";

const { pool, inRollback } = createTestDb();
afterAll(() => pool.end());

describe.skipIf(!databaseUrl)("listCollectionOptions (database)", () => {
  it("returns id, name and kind only, sorted by name", async () => {
    await inRollback(async (tx: TestTx) => {
      const t = tag();
      const [b] = await tx
        .insert(collections)
        .values({ slug: `zz-b-${t}`, name: `ZZ-${t} Bravo`, kind: "other", description: "d" })
        .returning();
      const [a] = await tx
        .insert(collections)
        .values({ slug: `zz-a-${t}`, name: `ZZ-${t} Alpha`, kind: "print" })
        .returning();
      const rows = await listCollectionOptions(tx as unknown as Db);
      const mine = rows.filter((r) => r.name.startsWith(`ZZ-${t}`));
      expect(mine).toEqual([
        { id: a.id, name: `ZZ-${t} Alpha`, kind: "print" },
        { id: b.id, name: `ZZ-${t} Bravo`, kind: "other" },
      ]);
    });
  });
});
