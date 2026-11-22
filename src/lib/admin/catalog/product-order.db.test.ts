import { afterAll, describe, expect, it } from "vitest";
import { getActiveProducts } from "@/lib/catalog/queries";
import { createTestDb, databaseUrl, products, tag, type TestTx } from "@/lib/catalog/test-db";
import type { Db } from "@/lib/db";
import { productSchema } from "./parse";
import { createProduct, listProducts, moveProduct, reorderProducts } from "./products";

describe("reorderProducts", () => {
  const ids = [1, 2, 3, 4];
  it("moves one place, to the top and to the bottom", () => {
    expect(reorderProducts(ids, 2, "up")).toEqual([1, 3, 2, 4]);
    expect(reorderProducts(ids, 1, "down")).toEqual([1, 3, 2, 4]);
    expect(reorderProducts(ids, 3, "top")).toEqual([4, 1, 2, 3]);
    expect(reorderProducts(ids, 0, "bottom")).toEqual([2, 3, 4, 1]);
  });
  it("does nothing at the ends or for an unknown product", () => {
    expect(reorderProducts(ids, 0, "up")).toEqual(ids);
    expect(reorderProducts(ids, 0, "top")).toEqual(ids);
    expect(reorderProducts(ids, 3, "down")).toEqual(ids);
    expect(reorderProducts(ids, 3, "bottom")).toEqual(ids);
    expect(reorderProducts(ids, -1, "top")).toEqual(ids);
  });
});

describe.skipIf(!databaseUrl)("product order (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());
  const asDb = (tx: TestTx) => tx as unknown as Db;

  async function make(tx: TestTx, label: string, position: number, status: "draft" | "active" = "active") {
    const [row] = await tx
      .insert(products)
      .values({ slug: `ord-${label}-${tag()}`, name: label, status, position })
      .returning();
    return row;
  }

  /** The test products' names, in the admin list's order. */
  async function adminOrder(tx: TestTx, mine: number[]) {
    return (await listProducts(asDb(tx))).filter((r) => mine.includes(r.id)).map((r) => r.name);
  }

  it("moves in the middle and at the ends, with gaps and duplicate positions", async () => {
    await inRollback(async (tx) => {
      // Duplicate positions (A, B) and gaps before C and D. Ties break by id.
      const a = await make(tx, "A", 1005);
      const b = await make(tx, "B", 1005);
      const c = await make(tx, "C", 1040);
      const d = await make(tx, "D", 1090);
      const mine = [a.id, b.id, c.id, d.id];
      expect(await adminOrder(tx, mine)).toEqual(["A", "B", "C", "D"]);

      await moveProduct(asDb(tx), c.id, "up");
      expect(await adminOrder(tx, mine)).toEqual(["A", "C", "B", "D"]);
      await moveProduct(asDb(tx), a.id, "down");
      expect(await adminOrder(tx, mine)).toEqual(["C", "A", "B", "D"]);
      await moveProduct(asDb(tx), d.id, "top");
      expect(await adminOrder(tx, mine)).toEqual(["D", "C", "A", "B"]);
      await moveProduct(asDb(tx), d.id, "up"); // already first: no change
      expect(await adminOrder(tx, mine)).toEqual(["D", "C", "A", "B"]);
      await moveProduct(asDb(tx), d.id, "bottom");
      expect(await adminOrder(tx, mine)).toEqual(["C", "A", "B", "D"]);
      await moveProduct(asDb(tx), d.id, "down"); // already last: no change
      expect(await adminOrder(tx, mine)).toEqual(["C", "A", "B", "D"]);

      // Positions are now a clean 0..n-1 run across every product.
      const all = await listProducts(asDb(tx));
      expect(all.map((r) => r.position)).toEqual(all.map((_, i) => i));
    });
  });

  it("puts a new product first", async () => {
    await inRollback(async (tx) => {
      await make(tx, "Old", -3);
      const created = await createProduct(
        asDb(tx),
        productSchema.parse({ name: `Fresh ${tag()}`, slug: "", description: "", status: "draft", collectionIds: [] }),
      );
      if (!created.ok) throw new Error("setup failed");
      const [first] = await listProducts(asDb(tx));
      expect(first.id).toBe(created.id);
    });
  });

  it("shows the admin order under Featured, hiding drafts without disturbing the rest", async () => {
    await inRollback(async (tx) => {
      const x = await make(tx, "X", 1001);
      const draft = await make(tx, "Draft", 1002, "draft");
      const y = await make(tx, "Y", 1003);
      const z = await make(tx, "Z", 1004);
      const mine = [x.id, draft.id, y.id, z.id];
      const shop = async () =>
        (await getActiveProducts({}, tx)).filter((p) => mine.includes(p.id)).map((p) => p.name);

      expect(await shop()).toEqual(["X", "Y", "Z"]);
      await moveProduct(asDb(tx), z.id, "up"); // moves above the hidden draft
      expect(await adminOrder(tx, mine)).toEqual(["X", "Draft", "Z", "Y"]);
      expect(await shop()).toEqual(["X", "Z", "Y"]);
      await moveProduct(asDb(tx), y.id, "top");
      expect(await shop()).toEqual(["Y", "X", "Z"]);
      expect((await getActiveProducts({ limit: 1 }, tx))[0].id).toBe(
        (await getActiveProducts({}, tx))[0].id,
      );
    });
  });
});
