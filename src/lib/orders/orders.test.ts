import { afterAll, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq, like, sql } from "drizzle-orm";
import {
  CONCURRENT_TEST_TIMEOUT_MS,
  collections,
  createTestDb,
  databaseUrl,
  productCollections,
  products,
  stockHolds,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import { customers, discountCodes, orderItems, orders, type Db } from "@/lib/db";
import { PRICE_CHECK_REASON_PREFIX } from "./create";
import { handleStripeEvent } from "./events";
import { processCheckoutSession } from "./process";
import { fakeCheckoutSession, fakeOrdersStripe } from "./test-utils";

// The thank-you offer is one row shared by every test database user, so these tests never issue
// real codes (see finalize-code.test.ts for how finalize issues one).
vi.mock("@/lib/discounts/one-time", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discounts/one-time")>()),
  issueThankYouCode: vi.fn(async () => null),
}));

// These tests commit real rows (concurrent transactions cannot share a rolled-back
// one), so everything is tagged and deleted again in afterAll.
describe.skipIf(!databaseUrl)("order creation from webhooks (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-orders-${run}`;
  const sessionPrefix = `cs_test_${run}_`;
  const stage = "development" as const;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(discountCodes).where(like(discountCodes.code, `ORD${run.toUpperCase()}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `${slugPrefix}%`));
    await pool.end();
  });

  let counter = 0;
  const nextSession = () => `${sessionPrefix}${++counter}`;

  async function makeVariant(stock: number) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Order test ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({
        productId: product.id,
        sku: `ORD-${run}-${n}`,
        size: "M",
        color: "Black",
        priceCents: 2500,
        stock,
      })
      .returning();
    return variant;
  }

  /** A product in the Women cut (a set) or the Dog cut (a bandana), for the free bandana offer. */
  async function makeCutVariant(cut: "women" | "dog", priceCents: number, stock = 10) {
    const variant = await makeVariant(stock);
    const [cutRow] = await testDb.select().from(collections).where(eq(collections.slug, cut));
    await testDb.insert(productCollections).values({ productId: variant.productId, collectionId: cutRow.id });
    await testDb.update(variants).set({ priceCents }).where(eq(variants.id, variant.id));
    return { ...variant, priceCents };
  }

  /** An active hold for a session; `lapsed` backdates it past its expiry. */
  async function makeHold(
    variantId: number,
    quantity: number,
    sessionId: string | null,
    options: { lapsed?: boolean; status?: "active" | "released" } = {},
  ) {
    const [hold] = await testDb
      .insert(stockHolds)
      .values({
        variantId,
        quantity,
        stripeCheckoutSessionId: sessionId,
        status: options.status ?? "active",
        expiresAt: options.lapsed
          ? sql`now() - interval '5 minutes'`
          : sql`now() + interval '10 minutes'`,
      })
      .returning();
    return hold;
  }

  const stockOf = async (variantId: number) =>
    (await testDb.select().from(variants).where(eq(variants.id, variantId)))[0].stock;
  const ordersFor = (sessionId: string) =>
    testDb.select().from(orders).where(eq(orders.stripeCheckoutSessionId, sessionId));

  function setup(sessions: Parameters<typeof fakeOrdersStripe>[0], refundError?: Error) {
    const fake = fakeOrdersStripe(sessions, { refundError });
    const sendEmail = vi.fn(async (message: unknown) => void message);
    return { ...fake, sendEmail, deps: { db, stripe: fake.stripe, sendEmail, stage } };
  }

  async function makeCustomer() {
    const [customer] = await testDb
      .insert(customers)
      .values({
        cognitoSub: `${slugPrefix}-customer-${++counter}`,
        email: "buyer@example.com",
      })
      .returning();
    return customer;
  }

  /** Runs one paid single-line session whose metadata carries `customerId`. */
  async function orderWithCustomerMetadata(customerId: string | undefined) {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const { deps } = setup([
      fakeCheckoutSession({
        id: sessionId,
        lines: [{ variantId: variant.id, quantity: 1 }],
        customerId,
      }),
    ]);
    const result = await processCheckoutSession(sessionId, deps);
    expect(result.outcome).toBe("created");
    return (await ordersFor(sessionId))[0];
  }

  it("links the order to the signed-in customer from the session metadata", async () => {
    const customer = await makeCustomer();
    const order = await orderWithCustomerMetadata(String(customer.id));
    expect(order.customerId).toBe(customer.id);
  });

  it("ignores invalid customer metadata and records a guest order", async () => {
    const customer = await makeCustomer();
    // A well-formed id for a customer that does not exist, plus malformed values.
    for (const bad of [String(customer.id + 100000), "abc", "0", "-3", "1e3", "12 ", "99999999999"]) {
      const order = await orderWithCustomerMetadata(bad);
      expect(order.customerId, `metadata ${bad}`).toBeNull();
    }
  });

  it("leaves a guest order without a customer", async () => {
    const order = await orderWithCustomerMetadata(undefined);
    expect(order.customerId).toBeNull();
  });

  it("creates the order, decrements stock, converts holds and sends one confirmation", async () => {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const hold = await makeHold(variant.id, 2, sessionId);
    const { deps, sendEmail } = setup([
      fakeCheckoutSession({
        id: sessionId,
        holdIds: [hold.id],
        lines: [{ variantId: variant.id, quantity: 2, unitPriceCents: 2500 }],
      }),
    ]);

    const result = await processCheckoutSession(sessionId, deps);
    expect(result.outcome).toBe("created");

    expect(await stockOf(variant.id)).toBe(3);
    const [holdAfter] = await testDb.select().from(stockHolds).where(eq(stockHolds.id, hold.id));
    expect(holdAfter.status).toBe("converted");

    const [order] = await ordersFor(sessionId);
    expect(order).toMatchObject({
      paymentStatus: "paid",
      fulfillmentStatus: "unfulfilled",
      packagePresetId: null,
      customerName: "Pat Buyer",
      needsAttention: false,
      customerId: null,
      email: "buyer@example.com",
      stripePaymentIntentId: `pi_test_${sessionId}`,
      subtotalCents: 5000,
      discountCents: 300,
      shippingCents: 800,
      taxCents: 250,
      totalCents: 5750,
      currency: "usd",
      shippingRateName: "Standard shipping",
      shippingAddress: {
        name: "Pat Shipping",
        line1: "123 Main St",
        line2: "Apt 4",
        city: "Orem",
        state: "UT",
        postalCode: "84057",
        country: "US",
        phone: "+18015550100",
      },
    });
    expect(order.confirmationEmailSentAt).not.toBeNull();

    const items = await testDb.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      variantId: variant.id,
      productName: "Test Tee",
      variantLabel: "Black / M",
      sku: variant.sku,
      unitPriceCents: 2500,
      quantity: 2,
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      to: "buyer@example.com",
      subject: expect.stringContaining(`MM-${order.id}`),
    });
  });

  it("ignores a paid session another stage created (shared Stripe sandbox)", async () => {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const { deps, sendEmail } = setup([
      fakeCheckoutSession({
        id: sessionId,
        stage: "staging",
        lines: [{ variantId: variant.id, quantity: 1 }],
      }),
    ]);

    expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("ignored");
    expect(await ordersFor(sessionId)).toHaveLength(0);
    expect(await stockOf(variant.id)).toBe(5);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  describe("price check against the database", () => {
    async function paidOrder(options: {
      heldQuantity: number;
      line: { quantity: number; unitPriceCents: number };
    }) {
      const variant = await makeVariant(5);
      const sessionId = nextSession();
      const hold = await makeHold(variant.id, options.heldQuantity, sessionId);
      const { deps } = setup([
        fakeCheckoutSession({
          id: sessionId,
          holdIds: [hold.id],
          lines: [{ variantId: variant.id, ...options.line }],
        }),
      ]);
      expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("created");
      return { variant, order: (await ordersFor(sessionId))[0] };
    }

    it("flags an order charged at a price that is not the variant's price", async () => {
      const { variant, order } = await paidOrder({
        heldQuantity: 1,
        line: { quantity: 1, unitPriceCents: 1 },
      });
      expect(order.needsAttention).toBe(true);
      expect(order.attentionReason).toContain(PRICE_CHECK_REASON_PREFIX);
      expect(order.attentionReason).toContain(`variant ${variant.id} charged 1 cents, price is 2500`);
      // Still a normal paid order: it is recorded and stock is taken, an admin decides.
      expect(order).toMatchObject({ paymentStatus: "paid", fulfillmentStatus: "unfulfilled" });
      expect(await stockOf(variant.id)).toBe(4);
    });

    it("flags an order whose quantity differs from the hold checkout took", async () => {
      const { variant, order } = await paidOrder({
        heldQuantity: 1,
        line: { quantity: 3, unitPriceCents: 2500 },
      });
      expect(order.needsAttention).toBe(true);
      expect(order.attentionReason).toContain(`variant ${variant.id} charged x3, held x1`);
    });

    it("does not flag an order that matches the database and its holds", async () => {
      const { order } = await paidOrder({
        heldQuantity: 2,
        line: { quantity: 2, unitPriceCents: 2500 },
      });
      expect(order.needsAttention).toBe(false);
      expect(order.attentionReason).toBeNull();
    });
  });

  it("turns the discount code a checkout reserved into the order's use, and frees the reservation", async () => {
    const variant = await makeVariant(5);
    const [code] = await testDb
      .insert(discountCodes)
      .values({
        code: `ORD${run.toUpperCase()}1`,
        kind: "thank_you",
        stripePromotionCodeId: `promo_ord_${run}`,
        stripeCouponId: `coupon_ord_${run}`,
        percentOff: 10,
      })
      .returning();
    const sessionId = nextSession();
    const hold = await makeHold(variant.id, 1, sessionId);
    await testDb
      .update(stockHolds)
      .set({ discountCodeId: code.id, discountReservationKey: String(code.id) })
      .where(eq(stockHolds.id, hold.id));
    const { deps } = setup([
      fakeCheckoutSession({ id: sessionId, holdIds: [hold.id], lines: [{ variantId: variant.id, quantity: 1, unitPriceCents: 2500 }] }),
    ]);

    expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("created");

    const [order] = await ordersFor(sessionId);
    expect(order.discountCodeId).toBe(code.id);
    const [after] = await testDb.select().from(stockHolds).where(eq(stockHolds.id, hold.id));
    expect(after.status).toBe("converted");
  });

  describe("the free bandana", () => {
    type Spec = { variant: { id: number }; quantity: number; unitPriceCents: number; free?: boolean };

    /** Pays a session whose lines are `specs`, with holds that add up the way checkout takes them. */
    async function paid(specs: Spec[]) {
      const sessionId = nextSession();
      const held = new Map<number, number>();
      for (const spec of specs) held.set(spec.variant.id, (held.get(spec.variant.id) ?? 0) + spec.quantity);
      const holds = [];
      for (const [variantId, quantity] of held) holds.push(await makeHold(variantId, quantity, sessionId));
      const { deps } = setup([
        fakeCheckoutSession({
          id: sessionId,
          holdIds: holds.map((h) => h.id),
          lines: specs.map((spec) => ({
            variantId: spec.variant.id,
            quantity: spec.quantity,
            unitPriceCents: spec.unitPriceCents,
            freeBandana: spec.free,
          })),
        }),
      ]);
      expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("created");
      const [order] = await ordersFor(sessionId);
      const items = await testDb.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
      return { order, items };
    }

    it("accepts one $0 bandana beside two sets, takes all its stock and keeps the plain label on the order", async () => {
      const set = await makeCutVariant("women", 6800);
      const bandana = await makeCutVariant("dog", 1800);
      const { order, items } = await paid([
        { variant: set, quantity: 2, unitPriceCents: 6800 },
        { variant: bandana, quantity: 1, unitPriceCents: 0, free: true },
        { variant: bandana, quantity: 2, unitPriceCents: 1800 },
      ]);
      expect(order.needsAttention).toBe(false);
      expect(order.attentionReason).toBeNull();
      expect(items.map((i) => [i.variantId, i.quantity, i.unitPriceCents])).toEqual([
        [set.id, 2, 6800],
        [bandana.id, 1, 0],
        [bandana.id, 2, 1800],
      ]);
      expect(items[1].variantLabel).toBe("Black / M");
      expect(await stockOf(set.id)).toBe(8);
      expect(await stockOf(bandana.id)).toBe(7);
    });

    it("accepts a lone free bandana, and one free bandana with four sets", async () => {
      const set = await makeCutVariant("women", 6800);
      const bandana = await makeCutVariant("dog", 1800);
      const { order } = await paid([
        { variant: set, quantity: 4, unitPriceCents: 6800 },
        { variant: bandana, quantity: 1, unitPriceCents: 0, free: true },
      ]);
      expect(order.needsAttention).toBe(false);
    });

    it("flags a $0 line on something that is not a bandana", async () => {
      const set = await makeCutVariant("women", 6800);
      const other = await makeCutVariant("women", 6800);
      const { order } = await paid([
        { variant: set, quantity: 2, unitPriceCents: 6800 },
        { variant: other, quantity: 1, unitPriceCents: 0 },
      ]);
      expect(order.needsAttention).toBe(true);
      expect(order.attentionReason).toContain(PRICE_CHECK_REASON_PREFIX);
      expect(order.attentionReason).toContain(`variant ${other.id} charged 0 cents, price is 6800 cents`);
    });

    it("flags two free bandana units, in one line or two", async () => {
      const set = await makeCutVariant("women", 6800);
      const bandana = await makeCutVariant("dog", 1800);
      const twoLines = await paid([
        { variant: set, quantity: 4, unitPriceCents: 6800 },
        { variant: bandana, quantity: 1, unitPriceCents: 0, free: true },
        { variant: bandana, quantity: 1, unitPriceCents: 0, free: true },
      ]);
      expect(twoLines.order.needsAttention).toBe(true);
      expect(twoLines.order.attentionReason).toContain(`variant ${bandana.id} charged 0 cents, price is 1800 cents`);

      const oneLine = await paid([
        { variant: set, quantity: 4, unitPriceCents: 6800 },
        { variant: bandana, quantity: 2, unitPriceCents: 0, free: true },
      ]);
      expect(oneLine.order.needsAttention).toBe(true);
      expect(oneLine.order.attentionReason).toContain(PRICE_CHECK_REASON_PREFIX);
    });

    it("flags a free bandana without two sets", async () => {
      const set = await makeCutVariant("women", 6800);
      const bandana = await makeCutVariant("dog", 1800);
      const oneSet = await paid([
        { variant: set, quantity: 1, unitPriceCents: 6800 },
        { variant: bandana, quantity: 1, unitPriceCents: 0, free: true },
      ]);
      expect(oneSet.order.needsAttention).toBe(true);
      expect(oneSet.order.attentionReason).toContain(`variant ${bandana.id} charged 0 cents`);

      const noSets = await paid([{ variant: bandana, quantity: 1, unitPriceCents: 0, free: true }]);
      expect(noSets.order.needsAttention).toBe(true);
    });

    it("still flags a free bandana whose quantity differs from the holds", async () => {
      const set = await makeCutVariant("women", 6800);
      const bandana = await makeCutVariant("dog", 1800);
      const sessionId = nextSession();
      const holds = [await makeHold(set.id, 2, sessionId), await makeHold(bandana.id, 1, sessionId)];
      const { deps } = setup([
        fakeCheckoutSession({
          id: sessionId,
          holdIds: holds.map((h) => h.id),
          lines: [
            { variantId: set.id, quantity: 2, unitPriceCents: 6800 },
            { variantId: bandana.id, quantity: 1, unitPriceCents: 0, freeBandana: true },
            { variantId: bandana.id, quantity: 1, unitPriceCents: 1800 },
          ],
        }),
      ]);
      await processCheckoutSession(sessionId, deps);
      const [order] = await ordersFor(sessionId);
      expect(order.attentionReason).toContain(`variant ${bandana.id} charged x2, held x1`);
    });
  });

  it("ignores a duplicate delivery: one order, one decrement, one email", async () => {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const hold = await makeHold(variant.id, 1, sessionId);
    const { deps, sendEmail } = setup([
      fakeCheckoutSession({
        id: sessionId,
        holdIds: [hold.id],
        lines: [{ variantId: variant.id, quantity: 1 }],
      }),
    ]);

    expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("created");
    expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("duplicate");

    expect(await ordersFor(sessionId)).toHaveLength(1);
    expect(await stockOf(variant.id)).toBe(4);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("handles two concurrent deliveries of the same event: one order, one decrement", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const hold = await makeHold(variant.id, 2, sessionId);
    const { deps, sendEmail } = setup([
      fakeCheckoutSession({
        id: sessionId,
        holdIds: [hold.id],
        lines: [{ variantId: variant.id, quantity: 2 }],
      }),
    ]);

    const results = await Promise.all([
      processCheckoutSession(sessionId, deps),
      processCheckoutSession(sessionId, deps),
    ]);

    expect(results.map((r) => r.outcome).sort()).toEqual(["created", "duplicate"]);
    expect(await ordersFor(sessionId)).toHaveLength(1);
    expect(await stockOf(variant.id)).toBe(3);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("does not create an order for an unpaid session", async () => {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const { deps, sendEmail } = setup([
      fakeCheckoutSession({
        id: sessionId,
        paid: false,
        lines: [{ variantId: variant.id, quantity: 1 }],
      }),
    ]);

    expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("unpaid");
    expect(await ordersFor(sessionId)).toHaveLength(0);
    expect(await stockOf(variant.id)).toBe(5);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("fulfills an order whose hold lapsed if the stock is still there", async () => {
    const variant = await makeVariant(3);
    const sessionId = nextSession();
    const hold = await makeHold(variant.id, 1, sessionId, { lapsed: true, status: "released" });
    const { deps } = setup([
      fakeCheckoutSession({
        id: sessionId,
        holdIds: [hold.id],
        lines: [{ variantId: variant.id, quantity: 1 }],
      }),
    ]);

    expect((await processCheckoutSession(sessionId, deps)).outcome).toBe("created");
    expect(await stockOf(variant.id)).toBe(2);
  });

  it("refunds and apologizes when the stock is gone, without touching stock", async () => {
    const variant = await makeVariant(1);
    const lapsedSession = nextSession();
    const otherSession = nextSession();
    // A's hold lapsed and was released; B then held and bought the last unit.
    const lapsedHold = await makeHold(variant.id, 1, lapsedSession, {
      lapsed: true,
      status: "released",
    });
    const otherHold = await makeHold(variant.id, 1, otherSession);
    const lapsed = fakeCheckoutSession({
      id: lapsedSession,
      holdIds: [lapsedHold.id],
      lines: [{ variantId: variant.id, quantity: 1 }],
    });
    const other = fakeCheckoutSession({
      id: otherSession,
      holdIds: [otherHold.id],
      lines: [{ variantId: variant.id, quantity: 1 }],
    });
    const { deps, sendEmail, refundCreate } = setup([lapsed, other]);

    expect((await processCheckoutSession(otherSession, deps)).outcome).toBe("created");
    expect(await stockOf(variant.id)).toBe(0);
    sendEmail.mockClear();

    const result = await processCheckoutSession(lapsedSession, deps);
    expect(result.outcome).toBe("oversold");

    const [order] = await ordersFor(lapsedSession);
    expect(order).toMatchObject({
      paymentStatus: "refunded",
      fulfillmentStatus: "canceled",
      needsAttention: true,
    });
    expect(order.attentionReason).toMatch(/oversold/i);
    expect(order.stripeRefundId).toBe("re_test_1");
    expect(await stockOf(variant.id)).toBe(0);
    const items = await testDb.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    expect(items).toHaveLength(1);

    expect(refundCreate).toHaveBeenCalledTimes(1);
    expect(refundCreate.mock.calls[0][0]).toMatchObject({
      payment_intent: `pi_test_${lapsedSession}`,
    });
    expect(refundCreate.mock.calls[0][1]).toEqual({
      idempotencyKey: `oversold-refund-${lapsedSession}`,
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      to: "buyer@example.com",
      subject: expect.stringContaining("refunded"),
    });

    // A repeat delivery neither refunds nor emails again.
    expect((await processCheckoutSession(lapsedSession, deps)).outcome).toBe("duplicate");
    expect(refundCreate).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("keeps the order and finishes the refund and email on a retry", async () => {
    const variant = await makeVariant(0);
    const sessionId = nextSession();
    const session = fakeCheckoutSession({
      id: sessionId,
      lines: [{ variantId: variant.id, quantity: 1 }],
    });
    const failing = setup([session], new Error("stripe is down"));

    await expect(processCheckoutSession(sessionId, failing.deps)).rejects.toThrow("stripe is down");
    const [saved] = await ordersFor(sessionId);
    expect(saved).toMatchObject({
      paymentStatus: "refunded",
      fulfillmentStatus: "canceled",
      needsAttention: true,
      stripeRefundId: null,
    });
    expect(failing.sendEmail).not.toHaveBeenCalled();

    const retry = setup([session]);
    expect((await processCheckoutSession(sessionId, retry.deps)).outcome).toBe("duplicate");
    expect(retry.refundCreate).toHaveBeenCalledTimes(1);
    expect(retry.sendEmail).toHaveBeenCalledTimes(1);
    expect((await ordersFor(sessionId))[0].stripeRefundId).toBe("re_test_1");
  });

  it("does not lose the order when the email fails, and resends on retry", async () => {
    const variant = await makeVariant(4);
    const sessionId = nextSession();
    const session = fakeCheckoutSession({
      id: sessionId,
      lines: [{ variantId: variant.id, quantity: 1 }],
    });
    const { stripe } = fakeOrdersStripe([session]);
    const failingEmail = vi.fn(async () => {
      throw new Error("ses is down");
    });

    await expect(
      processCheckoutSession(sessionId, { db, stripe, sendEmail: failingEmail, stage }),
    ).rejects.toThrow("ses is down");
    const [saved] = await ordersFor(sessionId);
    expect(saved.confirmationEmailSentAt).toBeNull();
    expect(await stockOf(variant.id)).toBe(3);

    const sendEmail = vi.fn(async () => {});
    await processCheckoutSession(sessionId, { db, stripe, sendEmail, stage });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await ordersFor(sessionId))[0].confirmationEmailSentAt).not.toBeNull();
    expect(await stockOf(variant.id)).toBe(3);
  });

  it("releases a session's holds when checkout.session.expired arrives", async () => {
    const variant = await makeVariant(5);
    const sessionId = nextSession();
    const hold = await makeHold(variant.id, 1, sessionId);
    const { deps } = setup([]);

    await handleStripeEvent(
      { type: "checkout.session.expired", data: { object: { id: sessionId } } } as Stripe.Event,
      deps,
    );

    const [after] = await testDb.select().from(stockHolds).where(eq(stockHolds.id, hold.id));
    expect(after.status).toBe("released");
    expect(await stockOf(variant.id)).toBe(5);
  });

  describe("charge.refunded", () => {
    async function paidOrder() {
      const variant = await makeVariant(5);
      const sessionId = nextSession();
      const { deps } = setup([
        fakeCheckoutSession({ id: sessionId, lines: [{ variantId: variant.id, quantity: 1 }] }),
      ]);
      await processCheckoutSession(sessionId, deps);
      return { variant, sessionId, deps };
    }
    const chargeEvent = (sessionId: string, amount: number, refunded: number) =>
      ({
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_test_1",
            amount,
            amount_refunded: refunded,
            payment_intent: `pi_test_${sessionId}`,
          },
        },
      }) as Stripe.Event;

    it("marks a partial refund, then a full refund, without restocking", async () => {
      const { variant, sessionId, deps } = await paidOrder();

      await handleStripeEvent(chargeEvent(sessionId, 5000, 1000), deps);
      expect((await ordersFor(sessionId))[0].paymentStatus).toBe("partially_refunded");

      await handleStripeEvent(chargeEvent(sessionId, 5000, 5000), deps);
      expect((await ordersFor(sessionId))[0].paymentStatus).toBe("refunded");

      // A late partial event must not move a refunded order backwards.
      await handleStripeEvent(chargeEvent(sessionId, 5000, 1000), deps);
      expect((await ordersFor(sessionId))[0].paymentStatus).toBe("refunded");

      expect(await stockOf(variant.id)).toBe(4);
    });

    it("leaves the fulfillment status alone, even on a shipped order", async () => {
      const { sessionId, deps } = await paidOrder();
      await testDb
        .update(orders)
        .set({ fulfillmentStatus: "shipped", shippedAt: new Date() })
        .where(eq(orders.stripeCheckoutSessionId, sessionId));

      await handleStripeEvent(chargeEvent(sessionId, 5000, 1000), deps);
      expect((await ordersFor(sessionId))[0]).toMatchObject({
        paymentStatus: "partially_refunded",
        fulfillmentStatus: "shipped",
      });

      await handleStripeEvent(chargeEvent(sessionId, 5000, 5000), deps);
      expect((await ordersFor(sessionId))[0]).toMatchObject({
        paymentStatus: "refunded",
        fulfillmentStatus: "shipped",
      });
    });

    it("ignores charges that are not ours", async () => {
      const { deps } = await paidOrder();
      await expect(
        handleStripeEvent(chargeEvent("cs_unknown", 5000, 5000), deps),
      ).resolves.toBeUndefined();
    });
  });

  it("answers unhandled event types without touching anything", async () => {
    const { deps, retrieve } = setup([]);
    await handleStripeEvent({ type: "customer.created", data: { object: {} } } as Stripe.Event, deps);
    expect(retrieve).not.toHaveBeenCalled();
  });
});
