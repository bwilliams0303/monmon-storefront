import { afterAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import {
  createTestDb,
  databaseUrl,
  images,
  products,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import { customers, orderItems, orders, type Db } from "@/lib/db";
import { getOrderByViewToken, getOrderView, sessionOwnsOrder } from "./view";

describe("getOrderByViewToken validation", () => {
  // These never reach the database: a malformed token is rejected first.
  const noDb = {} as Db;

  it.each([undefined, null, 42, "", "abc", "123", "not-a-uuid", "5b1f4a0e-8f7a-4c58-9f3a-0d2a4c3b6e1", "' or 1=1 --"])(
    "returns null for the malformed token %j",
    async (token) => {
      await expect(getOrderByViewToken(noDb, token)).resolves.toBeNull();
    },
  );
});

describe.skipIf(!databaseUrl)("order view loader (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const prefix = `test-view-${run}`;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${prefix}%`));
    await testDb.delete(products).where(like(products.slug, `${prefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `${prefix}%`));
    await pool.end();
  });

  let counter = 0;

  async function makeProduct() {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${prefix}-${n}`, name: `View test ${n}`, status: "active" })
      .returning();
    const [black, white] = await testDb
      .insert(variants)
      .values(
        ["Black", "White"].map((color, i) => ({
          productId: product.id,
          sku: `VIEW-${run}-${n}-${i}`,
          size: "M",
          color,
          priceCents: 2500,
          position: i,
        })),
      )
      .returning();
    return { product, black, white };
  }

  const image = (productId: number, name: string, position: number, variantId: number | null = null) => ({
    productId,
    variantId,
    alt: name,
    url400: `https://cdn.example.com/${prefix}/${name}-400.webp`,
    url800: `https://cdn.example.com/${prefix}/${name}-800.webp`,
    url1600: `https://cdn.example.com/${prefix}/${name}-1600.webp`,
    width: 400,
    height: 400,
    position,
  });

  async function makeOrder(
    lines: { variantId: number | null; name: string }[],
    customerId: number | null = null,
  ) {
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${prefix}-cs-${++counter}`,
        customerId,
        email: "buyer@example.com",
        subtotalCents: 2500,
        totalCents: 2500,
      })
      .returning();
    if (lines.length === 0) return order;
    await testDb.insert(orderItems).values(
      lines.map((line) => ({
        orderId: order.id,
        variantId: line.variantId,
        productName: line.name,
        variantLabel: "Black / M",
        sku: "X",
        unitPriceCents: 2500,
        quantity: 1,
      })),
    );
    return order;
  }

  it("gives every new order its own view token", async () => {
    const a = await makeOrder([]);
    const b = await makeOrder([]);
    expect(a.viewToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.viewToken).not.toBe(b.viewToken);
  });

  it("finds an order and its items by token, in either letter case", async () => {
    const { black } = await makeProduct();
    const order = await makeOrder([{ variantId: black.id, name: "Tee" }]);

    const found = await getOrderByViewToken(db, order.viewToken);
    expect(found?.order.id).toBe(order.id);
    expect(found?.items.map((item) => item.productName)).toEqual(["Tee"]);

    const upper = await getOrderByViewToken(db, order.viewToken.toUpperCase());
    expect(upper?.order.id).toBe(order.id);
  });

  it("returns null for a well-formed token that matches no order", async () => {
    await expect(getOrderByViewToken(db, crypto.randomUUID())).resolves.toBeNull();
  });

  it("uses the variant's own image first", async () => {
    const { product, black, white } = await makeProduct();
    await testDb.insert(images).values([
      image(product.id, "product-first", 0),
      image(product.id, "black-own", 5, black.id),
    ]);
    const order = await makeOrder([
      { variantId: black.id, name: "Black tee" },
      { variantId: white.id, name: "White tee" },
    ]);
    const view = await getOrderView(db, order.id);
    const byName = Object.fromEntries(view!.items.map((i) => [i.productName, i.image]));
    expect(byName["Black tee"]).toMatchObject({
      url: `https://cdn.example.com/${prefix}/black-own-400.webp`,
      alt: "black-own",
    });
    // Emails get a JPEG copy of the same picture (see /email-images).
    expect(byName["Black tee"]?.jpegUrl).toMatch(/\/email-images\/\d+\.jpg$/);
    // White has no image of its own: the product's first image.
    expect(byName["White tee"]?.url).toContain("product-first-400.webp");
  });

  it("falls back to the product's first image by position, preferring product-wide ones", async () => {
    const { product, black } = await makeProduct();
    await testDb.insert(images).values([
      image(product.id, "later", 3),
      image(product.id, "earlier", 1),
    ]);
    const order = await makeOrder([{ variantId: black.id, name: "Tee" }]);
    const view = await getOrderView(db, order.id);
    expect(view!.items[0].image?.url).toContain("earlier-400.webp");
  });

  it("does not show another colour's image when a product-wide one exists", async () => {
    const { product, black, white } = await makeProduct();
    await testDb.insert(images).values([
      image(product.id, "white-only", 0, white.id),
      image(product.id, "wide", 4),
    ]);
    const order = await makeOrder([{ variantId: black.id, name: "Tee" }]);
    const view = await getOrderView(db, order.id);
    expect(view!.items[0].image?.url).toContain("wide-400.webp");
  });

  it("has no image when the product has none, or the variant was deleted", async () => {
    const { black } = await makeProduct();
    const order = await makeOrder([
      { variantId: black.id, name: "No photos" },
      { variantId: null, name: "Deleted variant" },
    ]);
    const view = await getOrderView(db, order.id);
    expect(view!.items.map((i) => i.image)).toEqual([null, null]);
  });

  it("makes a relative stored image URL absolute", async () => {
    const { product, black } = await makeProduct();
    await testDb.insert(images).values({ ...image(product.id, "rel", 0), url400: "/seed/rel.webp" });
    const order = await makeOrder([{ variantId: black.id, name: "Tee" }]);
    const view = await getOrderView(db, order.id);
    expect(view!.items[0].image?.url).toMatch(/^https?:\/\/[^/]+\/seed\/rel\.webp$/);
  });

  it("knows whether a signed-in visitor owns the order", async () => {
    const [owner] = await testDb
      .insert(customers)
      .values({ cognitoSub: `${prefix}-owner`, email: "owner@example.com" })
      .returning();
    const owned = await makeOrder([], owner.id);
    const guest = await makeOrder([]);

    expect(await sessionOwnsOrder(db, { sub: `${prefix}-owner` }, owned)).toBe(true);
    expect(await sessionOwnsOrder(db, { sub: `${prefix}-someone-else` }, owned)).toBe(false);
    expect(await sessionOwnsOrder(db, { sub: `${prefix}-owner` }, guest)).toBe(false);
    // Looking must not create customers.
    const rows = await testDb.select().from(customers).where(eq(customers.cognitoSub, `${prefix}-someone-else`));
    expect(rows).toHaveLength(0);
  });
});
