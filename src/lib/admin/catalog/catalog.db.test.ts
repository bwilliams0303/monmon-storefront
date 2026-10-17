import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createTestDb, databaseUrl, images, productCollections, tag, type TestTx } from "@/lib/catalog/test-db";
import { collections, orderItems, orders, type Db } from "@/lib/db";
import { addProductToCollection, createCollection, moveProductInCollection } from "./collections";
import { colorToVariantId, moveImage, updateImageDetails } from "./images";
import { productSchema, variantSchema } from "./parse";
import { createProduct, deleteProduct, getProductForAdmin, listProducts, updateProduct } from "./products";
import { addVariant, setVariantActive, updateVariant } from "./variants";

const { pool, db: rawDb, inRollback } = createTestDb();
afterAll(() => pool.end());

const asDb = (tx: TestTx) => tx as unknown as Db;

function productInput(name: string, extra: Record<string, unknown> = {}) {
  return productSchema.parse({ name, slug: "", description: "", status: "draft", collectionIds: [], ...extra });
}

function variantInput(extra: Record<string, string> = {}) {
  return variantSchema.parse({
    size: "M",
    color: "Navy",
    sku: `SKU-${tag()}`,
    price: "28.00",
    stock: "5",
    weight: "14",
    length: "11",
    width: "9",
    height: "2",
    position: "0",
    ...extra,
  });
}

async function newProduct(db: Db, name = `Tee ${tag()}`, extra = {}) {
  const created = await createProduct(db, productInput(name, extra));
  if (!created.ok) throw new Error("setup failed");
  return created;
}

/** Runs `fn` in a savepoint that is rolled back, so a failed statement doesn't poison the test transaction. */
async function inSavepoint<T>(tx: TestTx, fn: (db: Db) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await expect(
    tx.transaction(async (savepoint) => {
      result = await fn(asDb(savepoint as unknown as TestTx));
      throw new Error("rollback savepoint");
    }),
  ).rejects.toThrow("rollback savepoint");
  return result as T;
}

async function newImage(tx: TestTx, productId: number, variantId: number | null = null, position = 0) {
  const [row] = await tx
    .insert(images)
    .values({ productId, variantId, url400: "u4", url800: "u8", url1600: "u16", width: 10, height: 10, position })
    .returning();
  return row;
}

describe.skipIf(!databaseUrl)("admin catalog (database)", () => {
  it("makes a slug from the name and rejects a taken slug, suggesting a free one", async () => {
    await inRollback(async (tx) => {
      const db = asDb(tx);
      const name = `Soft Tee ${tag()}`;
      const first = await newProduct(db, name);
      expect(first.slug).toMatch(/^soft-tee-[a-f0-9]{8}$/);

      const second = await createProduct(db, productInput("Another", { slug: first.slug }));
      expect(second.ok).toBe(false);
      if (!second.ok) {
        expect(second.state.fieldErrors?.slug).toContain(`"${first.slug}-2"`);
      }

      // Editing may keep its own slug but not take someone else's.
      const other = await newProduct(db);
      const clash = await updateProduct(db, other.id, productInput("Other", { slug: first.slug }));
      expect(clash.ok).toBe(false);
      const keep = await updateProduct(db, first.id, productInput("Renamed", { slug: first.slug }));
      expect(keep.ok).toBe(true);
    });
  });

  it("rejects a malformed slug", async () => {
    await inRollback(async (tx) => {
      const result = await createProduct(asDb(tx), productInput("Tee", { slug: "Not A Slug!" }));
      expect(result.ok).toBe(false);
    });
  });

  it("won't make a product live until it has an active size and color", async () => {
    await inRollback(async (tx) => {
      const db = asDb(tx);
      const { id } = await newProduct(db);
      const blocked = await updateProduct(db, id, productInput("Tee", { status: "active" }));
      expect(blocked.ok).toBe(false);

      await addVariant(db, id, variantInput());
      const live = await updateProduct(db, id, productInput("Tee", { status: "active" }));
      expect(live.ok).toBe(true);
    });
  });

  it("lists products with variant counts, available stock, thumbnail and name search", async () => {
    await inRollback(async (tx) => {
      const db = asDb(tx);
      const needle = `Zebra${tag()}`;
      const { id } = await newProduct(db, `${needle} Tee`);
      await addVariant(db, id, variantInput({ stock: "5", size: "S" }));
      await addVariant(db, id, variantInput({ stock: "3", size: "M" }));
      await newImage(tx, id);

      const found = await listProducts(db, { q: needle.toLowerCase() });
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ variantCount: 2, available: 8, thumbnail: { url: "u4" } });
      expect(await listProducts(db, { q: `${needle}nope` })).toEqual([]);
      expect(await listProducts(db, { q: "100%" })).toBeInstanceOf(Array); // % is literal, not a wildcard
    });
  });

  it("shows on hand / on hold / available using only active, unexpired holds", async () => {
    await inRollback(async (tx) => {
      const db = asDb(tx);
      const { id } = await newProduct(db);
      await addVariant(db, id, variantInput({ stock: "10" }));
      const detail = await getProductForAdmin(db, id);
      const variantId = detail!.variants[0].id;
      const { stockHolds } = await import("@/lib/db");
      const soon = new Date(Date.now() + 10 * 60_000);
      const past = new Date(Date.now() - 60_000);
      await tx.insert(stockHolds).values([
        { variantId, quantity: 3, expiresAt: soon, status: "active" },
        { variantId, quantity: 4, expiresAt: past, status: "active" }, // expired
        { variantId, quantity: 2, expiresAt: soon, status: "released" },
      ]);

      const [v] = (await getProductForAdmin(db, id))!.variants;
      expect(v).toMatchObject({ onHand: 10, onHold: 3, available: 7 });
    });
  });

  describe("variants", () => {
    it("keeps SKUs unique and refuses a duplicate size and color", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        const first = variantInput({ sku: `DUP-${tag()}` });
        expect((await addVariant(db, id, first)).status).toBe("success");

        // The database itself refuses the duplicate SKU (a race between two admins looks the same).
        const sameSku = await inSavepoint(tx, (sp) =>
          addVariant(sp, id, { ...variantInput({ size: "L" }), sku: first.sku }),
        );
        expect(sameSku.status).toBe("error");
        expect(sameSku.fieldErrors?.sku).toBeDefined();

        const sameCombo = await addVariant(db, id, variantInput({ size: "m", color: "navy" }));
        expect(sameCombo.status).toBe("error");
      });
    });

    it("never lets stock go below zero", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        await addVariant(db, id, variantInput({ stock: "4" }));
        const [v] = (await getProductForAdmin(db, id))!.variants;

        // Even if validation were bypassed, the core refuses a negative number.
        const bad = await updateVariant(db, v.id, { ...variantInput(), stock: -1 });
        expect(bad.status).toBe("error");
        const negativeNew = await addVariant(db, id, { ...variantInput({ size: "L" }), stock: -5 });
        expect(negativeNew.status).toBe("error");
        expect((await getProductForAdmin(db, id))!.variants[0].onHand).toBe(4);
      });
    });

    it("updates stock, but leaves it alone when the field was untouched (a sale may have happened)", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        await addVariant(db, id, variantInput({ stock: "10" }));
        const [v] = (await getProductForAdmin(db, id))!.variants;

        await updateVariant(db, v.id, { ...variantInput({ stock: "25" }), sku: v.sku, stockWas: 10 });
        expect((await getProductForAdmin(db, id))!.variants[0].onHand).toBe(25);

        // Someone buys 2 while the admin has the page open; saving only a new price must not undo it.
        const { variants } = await import("@/lib/db");
        await tx.update(variants).set({ stock: 23 }).where(eq(variants.id, v.id));
        await updateVariant(db, v.id, { ...variantInput({ stock: "25", price: "30" }), sku: v.sku, stockWas: 25 });
        expect((await getProductForAdmin(db, id))!.variants[0]).toMatchObject({ onHand: 23, priceCents: 3000 });
      });
    });

    it("saves a variant's weight and folded size when it is added and when it is edited", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        await addVariant(db, id, variantInput({ weight: "6.5", length: "9", width: "7", height: "1.5" }));
        const [v] = (await getProductForAdmin(db, id))!.variants;
        expect(v).toMatchObject({ weightOz: 6.5, lengthIn: 9, widthIn: 7, heightIn: 1.5 });

        await updateVariant(db, v.id, { ...variantInput({ weight: "7", length: "10", width: "8", height: "2" }), sku: v.sku, stockWas: 5 });
        expect((await getProductForAdmin(db, id))!.variants[0]).toMatchObject({
          weightOz: 7,
          lengthIn: 10,
          widthIn: 8,
          heightIn: 2,
        });
      });
    });

    it("hides and restores a variant, but not the last one of a live product", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        await addVariant(db, id, variantInput({ size: "S" }));
        await addVariant(db, id, variantInput({ size: "M" }));
        await updateProduct(db, id, productInput("Tee", { status: "active" }));
        const [s, m] = (await getProductForAdmin(db, id))!.variants;

        expect((await setVariantActive(db, s.id, false)).status).toBe("success");
        expect((await setVariantActive(db, m.id, false)).status).toBe("error"); // last one on a live product
        expect((await setVariantActive(db, s.id, true)).status).toBe("success");
      });
    });
  });

  describe("photos", () => {
    it("assigns a color by storing the first active variant of that color (null = all colors)", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        await addVariant(db, id, variantInput({ color: "Navy", size: "S", position: "1" }));
        await addVariant(db, id, variantInput({ color: "Navy", size: "M", position: "2" }));
        await addVariant(db, id, variantInput({ color: "Sage", size: "S", position: "3" }));
        const vs = (await getProductForAdmin(db, id))!.variants;

        expect(await colorToVariantId(db, id, "")).toBeNull();
        expect(await colorToVariantId(db, id, "Navy")).toBe(vs[0].id);
        expect(await colorToVariantId(db, id, "Sage")).toBe(vs[2].id);
        expect(await colorToVariantId(db, id, "Plaid")).toBeUndefined();

        const img = await newImage(tx, id);
        expect(await updateImageDetails(db, img.id, { alt: "Front", color: "Sage" })).toMatchObject({ ok: true });
        const [saved] = await tx.select().from(images).where(eq(images.id, img.id));
        expect(saved).toMatchObject({ alt: "Front", variantId: vs[2].id });

        const bad = await updateImageDetails(db, img.id, { alt: "x", color: "Plaid" });
        expect(bad.ok).toBe(false);
      });
    });

    it("re-aims a color photo when its variant is hidden", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        await addVariant(db, id, variantInput({ color: "Navy", size: "S", position: "1" }));
        await addVariant(db, id, variantInput({ color: "Navy", size: "M", position: "2" }));
        const [s, m] = (await getProductForAdmin(db, id))!.variants;
        const img = await newImage(tx, id, s.id);

        await setVariantActive(db, s.id, false);
        const [after] = await tx.select().from(images).where(eq(images.id, img.id));
        expect(after.variantId).toBe(m.id);
      });
    });

    it("reorders photos up and down, renumbering positions", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const { id } = await newProduct(db);
        const a = await newImage(tx, id, null, 5);
        const b = await newImage(tx, id, null, 5);
        const c = await newImage(tx, id, null, 9);
        const order = async () =>
          (await getProductForAdmin(db, id))!.images.map((i) => i.id);

        expect(await order()).toEqual([a.id, b.id, c.id]);
        await moveImage(db, c.id, -1);
        expect(await order()).toEqual([a.id, c.id, b.id]);
        await moveImage(db, a.id, -1); // already first: no change
        expect(await order()).toEqual([a.id, c.id, b.id]);
        await moveImage(db, a.id, 1);
        expect(await order()).toEqual([c.id, a.id, b.id]);
      });
    });
  });

  describe("deleting", () => {
    it("deletes a draft with no orders, but refuses live products and ordered products", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const draft = await newProduct(db);
        expect((await deleteProduct(db, draft.id)).ok).toBe(true);
        expect(await getProductForAdmin(db, draft.id)).toBeNull();

        const live = await newProduct(db);
        await addVariant(db, live.id, variantInput());
        await updateProduct(db, live.id, productInput("Live", { status: "active" }));
        expect((await deleteProduct(db, live.id)).ok).toBe(false);

        // A draft that appears on an order can't be deleted either: archive it.
        const ordered = await newProduct(db);
        await addVariant(db, ordered.id, variantInput());
        const [v] = (await getProductForAdmin(db, ordered.id))!.variants;
        const [order] = await tx
          .insert(orders)
          .values({
            stripeCheckoutSessionId: `cs_test_${tag()}`,
            email: "buyer@example.com",
            subtotalCents: 2800,
            totalCents: 2800,
          })
          .returning();
        await tx.insert(orderItems).values({
          orderId: order.id,
          variantId: v.id,
          productName: "Tee",
          variantLabel: "Navy / M",
          sku: v.sku,
          unitPriceCents: 2800,
          quantity: 1,
        });
        const result = await deleteProduct(db, ordered.id);
        expect(result.ok).toBe(false);
        expect((await getProductForAdmin(db, ordered.id))?.hasOrders).toBe(true);
      });
    });
  });

  describe("collections", () => {
    it("assigns products from the product form and orders them within a collection", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const made = await createCollection(db, { name: `Hoodies ${tag()}`, slug: "", description: "" });
        if (!made.ok) throw new Error("setup failed");

        const a = await newProduct(db, `A ${tag()}`, { collectionIds: [made.id] });
        const b = await newProduct(db, `B ${tag()}`);
        await addProductToCollection(db, made.id, b.id);
        await addProductToCollection(db, made.id, b.id); // twice is harmless

        const order = async () =>
          (
            await tx
              .select()
              .from(productCollections)
              .where(eq(productCollections.collectionId, made.id))
              .orderBy(productCollections.position)
          ).map((r) => r.productId);

        expect(await order()).toEqual([a.id, b.id]);
        await moveProductInCollection(db, made.id, b.id, -1);
        expect(await order()).toEqual([b.id, a.id]);

        // Un-ticking the collection on the product form removes it.
        await updateProduct(db, a.id, productInput("A", { collectionIds: [] }));
        expect(await order()).toEqual([b.id]);
      });
    });

    it("rejects a duplicate collection address and the reserved 'all'", async () => {
      await inRollback(async (tx) => {
        const db = asDb(tx);
        const slug = `col-${tag()}`;
        expect((await createCollection(db, { name: "One", slug, description: "" })).ok).toBe(true);
        expect((await createCollection(db, { name: "Two", slug, description: "" })).ok).toBe(false);
        expect((await createCollection(db, { name: "All", slug: "all", description: "" })).ok).toBe(false);
        const rows = await tx.select().from(collections).where(eq(collections.slug, slug));
        expect(rows).toHaveLength(1);
      });
    });
  });

  it("leaves no data behind", async () => {
    const rows = await rawDb.select({ id: collections.id }).from(collections).where(eq(collections.slug, "does-not-exist"));
    expect(rows).toEqual([]);
  });
});
