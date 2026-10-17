import { afterAll, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq, like, sql } from "drizzle-orm";
import {
  CONCURRENT_TEST_TIMEOUT_MS,
  createTestDb,
  databaseUrl,
  products,
  stockHolds,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import { customers, orderItems, orders, type Db } from "@/lib/db";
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
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `${slugPrefix}%`));
    await pool.end();
  });

  let counter = 0;
  const nextSession = () => `${sessionPrefix}${++counter}`;

  async function makeVariant(stock: number, weightOz: number | null = null, sizeIn: number | null = null) {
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
        weightOz,
        lengthIn: sizeIn,
        widthIn: sizeIn,
        heightIn: sizeIn,
        stock,
      })
      .returning();
    return variant;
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

  it("saves each unit's weight and folded size on the order line, so a later edit to the variant does not change the order", async () => {
    const weighed = await makeVariant(5, 14, 9);
    const unweighed = await makeVariant(5);
    const sessionId = nextSession();
    const { deps } = setup([
      fakeCheckoutSession({
        id: sessionId,
        lines: [
          { variantId: weighed.id, quantity: 2 },
          { variantId: unweighed.id, quantity: 1 },
        ],
      }),
    ]);

    await processCheckoutSession(sessionId, deps);
    await testDb
      .update(variants)
      .set({ weightOz: 99, lengthIn: 50, widthIn: 50, heightIn: 50 })
      .where(eq(variants.id, weighed.id));

    const [order] = await ordersFor(sessionId);
    const items = await testDb.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    expect(items.find((item) => item.variantId === weighed.id)).toMatchObject({
      weightOz: 14,
      lengthIn: 9,
      widthIn: 9,
      heightIn: 9,
    });
    expect(items.find((item) => item.variantId === unweighed.id)).toMatchObject({
      weightOz: null,
      lengthIn: null,
      widthIn: null,
      heightIn: null,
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
