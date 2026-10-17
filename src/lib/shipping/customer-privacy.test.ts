import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { getCartDetail } from "@/lib/cart/queries";
import {
  getActiveProducts,
  getListingDetails,
  getProductBySlug,
  getProductsInCollection,
  searchProducts,
} from "@/lib/catalog/queries";
import { createTestDb, databaseUrl, products, tag, variants, collections, productCollections } from "@/lib/catalog/test-db";
import { getCustomerOrder } from "@/lib/auth/orders";
import { orderConfirmationEmail, orderShippedEmail } from "@/lib/email/templates";
import { orderItems, orders, customers, type Db } from "@/lib/db";
import { customerOrderColumns, customerOrderItemColumns } from "@/lib/orders/customer-columns";
import { getOrderByViewToken, getOrderView } from "@/lib/orders/view";

// Weights and folded sizes are admin-only data. These tests make sure no customer-facing code can
// read them, and that what customers are sent never contains them.

const ADMIN_ONLY = /\b(weightOz|lengthIn|widthIn|heightIn|actualWeightOz|weight_oz|length_in|width_in|height_in|actual_weight_oz)\b/;

const root = path.resolve(__dirname, "../../..");

function sourceFiles(dir: string, skip: (relative: string) => boolean = () => false): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const relative = `${dir}/${name}`;
    if (skip(relative)) continue;
    const full = path.join(root, relative);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(relative, skip));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(relative);
  }
  return out;
}

describe("customer-facing source never mentions weights or folded sizes", () => {
  const customerFacing = [
    // Every page, route and layout except the admin ones.
    ...sourceFiles("src/app", (relative) => relative === "src/app/admin"),
    // Every component except the admin ones (client components receive props from pages).
    ...sourceFiles("src/components", (relative) => relative === "src/components/admin"),
    // What the storefront reads and what leaves the site.
    ...sourceFiles("src/lib/catalog"),
    ...sourceFiles("src/lib/cart"),
    ...sourceFiles("src/lib/checkout"),
    ...sourceFiles("src/lib/email"),
    ...sourceFiles("src/lib/auth"),
    ...sourceFiles("src/lib/reviews"),
    "src/lib/orders/view.ts",
    "src/lib/orders/display.ts",
    "src/lib/stripe.ts",
  ].filter((file) => {
    try {
      statSync(path.join(root, file));
      return true;
    } catch {
      return false;
    }
  });

  it("covers the pages, components and libraries a customer touches", () => {
    expect(customerFacing.length).toBeGreaterThan(50);
    expect(customerFacing).toContain("src/lib/catalog/queries.ts");
    expect(customerFacing).toContain("src/app/orders/[token]/page.tsx");
    expect(customerFacing.some((file) => file.startsWith("src/app/admin"))).toBe(false);
  });

  it.each(customerFacing)("%s", (file) => {
    const text = readFileSync(path.join(root, file), "utf8");
    const match = ADMIN_ONLY.exec(text);
    expect(match, `${file} mentions ${match?.[0]}; weights and sizes are admin-only`).toBeNull();
  });
});

describe("customer order columns", () => {
  it("leave out every weight and size", () => {
    expect(Object.keys(customerOrderItemColumns)).not.toEqual(expect.arrayContaining(["weightOz"]));
    for (const key of ["weightOz", "lengthIn", "widthIn", "heightIn"]) {
      expect(customerOrderItemColumns).not.toHaveProperty(key);
    }
    expect(customerOrderColumns).not.toHaveProperty("actualWeightOz");
    // ...but still select the rest.
    expect(customerOrderItemColumns).toHaveProperty("productName");
    expect(customerOrderColumns).toHaveProperty("viewToken");
  });
});

// Distinctive numbers, so a leak cannot be mistaken for a price or a quantity.
const WEIGHT = 13.37;
const LENGTH = 21.37;
const WIDTH = 17.31;
const HEIGHT = 3.33;
const SCALE = 77.77;
const VALUES = ["13.37", "21.37", "17.31", "3.33", "77.77"];

function expectNoMeasurements(value: unknown, label: string) {
  const json = JSON.stringify(value);
  expect(json, `${label} has a weight or size key`).not.toMatch(ADMIN_ONLY);
  for (const text of VALUES) expect(json, `${label} contains ${text}`).not.toContain(text);
}

describe.skipIf(!databaseUrl)("what customers can read (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function setup(tx: Parameters<Parameters<typeof inRollback>[0]>[0]) {
    const id = tag();
    const [product] = await tx
      .insert(products)
      .values({ slug: `privacy-${id}`, name: `Privacy ${id}`, status: "active" })
      .returning();
    const [collection] = await tx
      .insert(collections)
      .values({ slug: `privacy-c-${id}`, name: `Privacy collection ${id}` })
      .returning();
    await tx.insert(productCollections).values({ productId: product.id, collectionId: collection.id });
    const [variant] = await tx
      .insert(variants)
      .values({
        productId: product.id,
        sku: `PRIV-${id}`,
        size: "M",
        color: "Black",
        priceCents: 2800,
        stock: 5,
        weightOz: WEIGHT,
        lengthIn: LENGTH,
        widthIn: WIDTH,
        heightIn: HEIGHT,
      })
      .returning();
    return { id, product, collection, variant };
  }

  it("the storefront catalog and cart queries return no weights or sizes", async () => {
    await inRollback(async (tx) => {
      const { id, product, collection, variant } = await setup(tx);
      const db = tx as unknown as Db;

      const detail = await getProductBySlug(product.slug, db);
      expect(detail?.variants).toHaveLength(1); // the variant is really there
      expectNoMeasurements(detail, "product page");
      expectNoMeasurements(await getActiveProducts({}, db), "product list");
      expectNoMeasurements(await getProductsInCollection(collection.id, db), "collection page");
      expectNoMeasurements(await searchProducts(`Privacy ${id}`, db), "search");
      expectNoMeasurements([...(await getListingDetails([product.id], db)).values()], "listing details");
      expectNoMeasurements(await getCartDetail([{ variantId: variant.id, quantity: 2 }], db), "cart");
    });
  });

  it("a customer's order, the private order link and the emails carry no weights or sizes", async () => {
    await inRollback(async (tx) => {
      const { variant } = await setup(tx);
      const db = tx as unknown as Db;
      const [customer] = await tx
        .insert(customers)
        .values({ cognitoSub: `privacy-${tag()}`, email: "buyer@example.com" })
        .returning();
      const [order] = await tx
        .insert(orders)
        .values({
          stripeCheckoutSessionId: `cs_test_privacy_${tag()}`,
          customerId: customer.id,
          email: "buyer@example.com",
          subtotalCents: 5600,
          totalCents: 5600,
          actualWeightOz: SCALE,
        })
        .returning();
      await tx.insert(orderItems).values({
        orderId: order.id,
        variantId: variant.id,
        productName: "Privacy Tee",
        variantLabel: "Black / M",
        sku: variant.sku,
        unitPriceCents: 2800,
        quantity: 2,
        weightOz: WEIGHT,
        lengthIn: LENGTH,
        widthIn: WIDTH,
        heightIn: HEIGHT,
      });

      const owned = await getCustomerOrder(db, customer.id, String(order.id));
      expect(owned?.items).toHaveLength(1);
      expectNoMeasurements(owned, "account order");

      const byLink = await getOrderByViewToken(db, order.viewToken);
      expect(byLink?.items).toHaveLength(1);
      expectNoMeasurements(byLink, "private order page");

      const view = await getOrderView(db, order.id);
      expect(view?.items).toHaveLength(1);
      expectNoMeasurements(view, "order view");
      expectNoMeasurements(orderConfirmationEmail(view!), "confirmation email");
      expectNoMeasurements(orderShippedEmail(view!), "shipped email");
    });
  });
});
