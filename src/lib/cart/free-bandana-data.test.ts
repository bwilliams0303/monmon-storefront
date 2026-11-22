import { afterAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import {
  collections,
  createTestDb,
  databaseUrl,
  images,
  productCollections,
  products,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import type { Db } from "@/lib/db";
import { getBandanaOptions, getCartFreeBandana, getVariantRoles } from "./free-bandana-data";
import { cartDiscountLines, getCartDetail } from "./queries";

describe.skipIf(!databaseUrl)("free bandana, from the database (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-bandana-${run}`;
  let counter = 0;

  afterAll(async () => {
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  async function make(cut: "women" | "dog" | null, priceCents: number, options: { stock?: number; compareAtCents?: number } = {}) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Bandana test ${n}`, status: "active" })
      .returning();
    if (cut) {
      const [row] = await testDb.select().from(collections).where(eq(collections.slug, cut));
      await testDb.insert(productCollections).values({ productId: product.id, collectionId: row.id });
    }
    const [variant] = await testDb
      .insert(variants)
      .values({
        productId: product.id,
        sku: `BND-${run}-${n}`,
        size: "One size",
        color: `Print ${n}`,
        priceCents,
        compareAtCents: options.compareAtCents ?? null,
        stock: options.stock ?? 10,
      })
      .returning();
    return variant;
  }

  it("reads what each variant is from its cut: Dog is a bandana, any other cut a set", async () => {
    const set = await make("women", 6800);
    const bandana = await make("dog", 1800);
    const tee = await make(null, 2800);
    const roles = await getVariantRoles([set.id, bandana.id, tee.id, 999_999_999], db);
    expect(roles.get(set.id)).toBe("set");
    expect(roles.get(bandana.id)).toBe("bandana");
    expect(roles.get(tee.id)).toBe("other");
    expect(roles.get(999_999_999)).toBe("other");
  });

  it("makes one unit free in the cart's lines and totals, and 3 bandanas cost two", async () => {
    const set = await make("women", 6800);
    const bandana = await make("dog", 1800);
    const detail = await getCartDetail(
      [
        { variantId: set.id, quantity: 2 },
        { variantId: bandana.id, quantity: 3 },
      ],
      db,
    );
    const line = detail.lines[1];
    expect(line).toMatchObject({ role: "bandana", freeUnits: 1, quantity: 3, lineTotalCents: 3600 });
    expect(detail.lines[0]).toMatchObject({ role: "set", freeUnits: 0, lineTotalCents: 13600 });
    expect(detail.subtotalCents).toBe(13600 + 3600);
    expect(detail.canCheckout).toBe(true);
  });

  it("charges nothing for a lone free bandana and leaves it out of what a code sees", async () => {
    const set = await make("women", 6800);
    const bandana = await make("dog", 1800);
    const detail = await getCartDetail(
      [
        { variantId: set.id, quantity: 2 },
        { variantId: bandana.id, quantity: 1 },
      ],
      db,
    );
    expect(detail.lines[1]).toMatchObject({ freeUnits: 1, lineTotalCents: 0 });
    expect(cartDiscountLines(detail.lines)).toEqual([{ totalCents: 13600, onSale: false }]);
  });

  it("makes nothing free with one set, with bandanas alone, or when a set is sold out", async () => {
    const set = await make("women", 6800);
    const soldOut = await make("women", 6800, { stock: 0 });
    const bandana = await make("dog", 1800);
    for (const cart of [
      [
        { variantId: set.id, quantity: 1 },
        { variantId: bandana.id, quantity: 1 },
      ],
      [{ variantId: bandana.id, quantity: 2 }],
      [
        { variantId: set.id, quantity: 1 },
        { variantId: soldOut.id, quantity: 1 },
        { variantId: bandana.id, quantity: 1 },
      ],
    ]) {
      const detail = await getCartDetail(cart, db);
      expect(detail.lines.every((l) => l.freeUnits === 0)).toBe(true);
      expect((await getCartFreeBandana(cart, db)).freeVariantId).toBeNull();
    }
  });

  it("gives the highest-priced bandana's unit away and keeps a sale bandana at its sale price", async () => {
    const set = await make("women", 6800);
    const sale = await make("dog", 1530, { compareAtCents: 1800 });
    const full = await make("dog", 1800);
    const cart = [
      { variantId: set.id, quantity: 2 },
      { variantId: sale.id, quantity: 1 },
      { variantId: full.id, quantity: 1 },
    ];
    const detail = await getCartDetail(cart, db);
    expect(detail.lines.map((l) => l.freeUnits)).toEqual([0, 0, 1]);
    expect(detail.lines[1].lineTotalCents).toBe(1530);
    expect(await getCartFreeBandana(cart, db)).toEqual({ qualifies: true, freeVariantId: full.id, hasBandana: true });
  });

  it("reports what the cart has earned, for the notice", async () => {
    const set = await make("women", 6800);
    const bandana = await make("dog", 1800);
    expect(await getCartFreeBandana([{ variantId: set.id, quantity: 2 }], db)).toEqual({
      qualifies: true,
      freeVariantId: null,
      hasBandana: false,
    });
    expect(
      await getCartFreeBandana(
        [
          { variantId: set.id, quantity: 1 },
          { variantId: bandana.id, quantity: 1 },
        ],
        db,
      ),
    ).toEqual({ qualifies: false, freeVariantId: null, hasBandana: true });
    expect(await getCartFreeBandana([], db)).toEqual({ qualifies: false, freeVariantId: null, hasBandana: false });
  });

  it("offers each in-stock bandana print and leaves out the sold-out ones", async () => {
    const inStock = await make("dog", 1800, { stock: 3 });
    const soldOut = await make("dog", 1800, { stock: 0 });
    const options = await getBandanaOptions(db);
    expect(options.map((o) => o.variantId)).toContain(inStock.id);
    expect(options.map((o) => o.variantId)).not.toContain(soldOut.id);
    expect(options.find((o) => o.variantId === inStock.id)).toMatchObject({ print: inStock.color, priceCents: 1800 });
  });

  it("returns the print's own image, not a sibling print's, on the cart line and the bandana option", async () => {
    const bandana = await make("dog", 1800, { stock: 3 });
    const [sibling] = await testDb
      .insert(variants)
      .values({
        productId: bandana.productId,
        sku: `BND-${run}-sib`,
        size: "One size",
        color: "Other print",
        priceCents: 1800,
        stock: 3,
      })
      .returning();
    const picture = (name: string) => ({
      productId: bandana.productId,
      alt: name,
      url400: `/${name}-400.jpg`,
      url800: `/${name}-800.jpg`,
      url1600: `/${name}-1600.jpg`,
      width: 400,
      height: 500,
    });
    await testDb.insert(images).values({ ...picture("sibling"), variantId: sibling.id, position: 0 });
    const [own] = await testDb.insert(images).values({ ...picture("own"), variantId: bandana.id, position: 1 }).returning();
    const expected = {
      id: own.id,
      variantId: bandana.id,
      alt: "own",
      url400: "/own-400.jpg",
      url800: "/own-800.jpg",
      url1600: "/own-1600.jpg",
      width: 400,
      height: 500,
      videoUrl: null,
    };

    const detail = await getCartDetail([{ variantId: bandana.id, quantity: 1 }], db);
    expect(detail.lines[0].image).toEqual(expected);
    const option = (await getBandanaOptions(db)).find((o) => o.variantId === bandana.id);
    expect(option?.image).toEqual(expected);
  });
});
