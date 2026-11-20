import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, products, tag, variants } from "@/lib/catalog/test-db";
import { orders, type Db } from "@/lib/db";
import { processCheckoutSession } from "./process";
import { fakeCheckoutSession, fakeOrdersStripe } from "./test-utils";

// The thank-you offer is one row shared by every test database user, so these tests never issue
// real codes (see finalize-code.test.ts).
vi.mock("@/lib/discounts/one-time", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discounts/one-time")>()),
  issueThankYouCode: vi.fn(async () => null),
}));

describe.skipIf(!databaseUrl)("processCheckoutSession and the shipping service (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-process-${run}`;
  const sessionPrefix = `cs_test_${run}_`;
  const stage = "development" as const;
  let counter = 0;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  async function makeVariant() {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Process test ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `PRC-${run}-${n}`, size: "M", color: "Black", priceCents: 2500, stock: 10 })
      .returning();
    return variant;
  }

  /** Processes a paid session whose shipping rate carries the given service metadata. */
  async function pay(service: string) {
    const variant = await makeVariant();
    const sessionId = `${sessionPrefix}${++counter}`;
    const fake = fakeCheckoutSession({ id: sessionId, lines: [{ variantId: variant.id, quantity: 1 }] });
    const session = {
      ...fake.session,
      shipping_cost: {
        amount_subtotal: 800,
        shipping_rate: { display_name: `${service} shipping`, metadata: { service } },
      },
    };
    const stripe = fakeOrdersStripe([{ ...fake, session }]);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const result = await processCheckoutSession(sessionId, { db, stripe: stripe.stripe, sendEmail, stage });
    if (!("orderId" in result)) throw new Error(`Expected an order, got ${result.outcome}`);
    const [order] = await testDb.select().from(orders).where(eq(orders.id, result.orderId));
    return { order, stripe };
  }

  it("asks Stripe to expand the shipping rate, the only place the service is recorded", async () => {
    const { stripe } = await pay("standard");
    expect(stripe.retrieve).toHaveBeenCalledWith(expect.any(String), {
      expand: expect.arrayContaining(["shipping_cost.shipping_rate"]),
    });
  });

  it("saves an express session's service on the order row", async () => {
    const { order } = await pay("express");
    expect(order.shippingService).toBe("express");
  });

  it("saves a standard session's service on the order row", async () => {
    const { order } = await pay("standard");
    expect(order.shippingService).toBe("standard");
  });
});
