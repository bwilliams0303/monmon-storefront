import { afterAll, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq, inArray, like } from "drizzle-orm";
import {
  CONCURRENT_TEST_TIMEOUT_MS,
  createTestDb,
  databaseUrl,
  products,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import { buyOneLabel } from "@/lib/admin/orders/bulk";
import { discountCodes, orderItems, orders, packagePresets, type Db } from "@/lib/db";
import { buyLabel } from "@/lib/shipping/buy-label";
import type { ShippoClient, ShippoPurchase } from "@/lib/shipping/shippo";
import { cancelOrder, completeCancel, getCancelState, type CancelDeps } from "./cancel";
import { handleStripeEvent } from "./events";
import { OVERSOLD_REASON_PREFIX } from "./create";
import { finalizeOrder, type OrdersStripe } from "./finalize";

const MINUTE = 60 * 1000;

// These tests commit real rows (concurrent claims cannot share a rolled-back transaction),
// so everything is tagged and deleted again in afterAll.
describe.skipIf(!databaseUrl)("customer cancel (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-cancel-${run}`;
  const sessionPrefix = `cs_test_cancel_${run}_`;
  const codePrefix = `TESTC${run.toUpperCase()}`;
  let counter = 0;

  afterAll(async () => {
    const mine = await testDb
      .select({ id: orders.id })
      .from(orders)
      .where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    const ids = mine.map((order) => order.id);
    if (ids.length > 0) await testDb.delete(discountCodes).where(inArray(discountCodes.sourceOrderId, ids));
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(discountCodes).where(like(discountCodes.code, `${codePrefix}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await testDb.delete(packagePresets).where(like(packagePresets.name, `${slugPrefix}%`));
    await pool.end();
  });

  async function makeVariant(stock: number) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Cancel test ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({
        productId: product.id,
        sku: `CNL-${run}-${n}`,
        size: "M",
        color: "Black",
        priceCents: 2500,
        // The measurements are looked up here for an order line that has none saved.
        weightOz: 14,
        lengthIn: 0.3,
        widthIn: 0.3,
        heightIn: 0.3,
        stock,
      })
      .returning();
    return variant;
  }

  /**
   * A paid order with one line of 2 units of a fresh variant (stock 3 on the shelf after the sale).
   * `ageMinutes` is how long ago it was placed, by the database's own clock.
   */
  async function makeOrder(
    options: { ageMinutes?: number } & Partial<typeof orders.$inferInsert> = {},
  ) {
    const { ageMinutes = 10, ...values } = options;
    const variant = await makeVariant(3);
    const n = ++counter;
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${n}`,
        stripePaymentIntentId: `pi_test_${run}_${n}`,
        email: "buyer@example.com",
        subtotalCents: 5000,
        totalCents: 5800,
        shippingAddress: {
          name: "Test Buyer",
          line1: "123 Fake St",
          city: "Orem",
          state: "UT",
          postalCode: "84057",
          country: "US",
        },
        createdAt: new Date(Date.now() - ageMinutes * MINUTE),
        ...values,
      })
      .returning();
    await testDb.insert(orderItems).values({
      orderId: order.id,
      variantId: variant.id,
      productName: "Test Tee",
      variantLabel: "Black / M",
      sku: variant.sku,
      unitPriceCents: 2500,
      quantity: 2,
    });
    return { order, variant };
  }

  const reload = async (id: number) => (await testDb.select().from(orders).where(eq(orders.id, id)))[0];
  const stockOf = async (variantId: number) =>
    (await testDb.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId)))[0].stock;

  /** A thank-you code row for the order, as `issueThankYouCode` leaves it (switched off, waiting to start). */
  async function makeCode(orderId: number) {
    const n = ++counter;
    const [row] = await testDb
      .insert(discountCodes)
      .values({
        code: `${codePrefix}${n}`,
        kind: "thank_you",
        sourceOrderId: orderId,
        stripePromotionCodeId: `promo_${run}_${n}`,
        stripeCouponId: `coupon_${run}_${n}`,
        percentOff: 10,
        maxRedemptions: 1,
        active: false,
        activatesAt: new Date(Date.now() + 60 * MINUTE),
      })
      .returning();
    return row;
  }

  function setup(
    options: {
      refundError?: Error & { code?: string };
      refundDelayMs?: number;
      emailError?: Error;
      couponError?: Error;
    } = {},
  ) {
    const refundCreate = vi.fn(async (params: unknown, requestOptions: unknown) => {
      void params;
      void requestOptions;
      await new Promise((resolve) => setTimeout(resolve, options.refundDelayMs ?? 0));
      if (options.refundError) throw options.refundError;
      return { id: `re_test_${run}` };
    });
    const promotionUpdate = vi.fn(async (id: string, params: unknown) => {
      void params;
      return { id };
    });
    const couponCreate = vi.fn(async (params: unknown) => {
      void params;
      if (options.couponError) throw options.couponError;
      return { id: `coupon_${run}_${++counter}` };
    });
    const promotionCreate = vi.fn(async (params: unknown, requestOptions: unknown) => {
      void params;
      void requestOptions;
      return { id: `promo_${run}_${++counter}` };
    });
    const stripe = {
      refunds: { create: refundCreate },
      coupons: { create: couponCreate, del: vi.fn(async () => ({ deleted: true })) },
      promotionCodes: { create: promotionCreate, update: promotionUpdate, list: vi.fn() },
    } as unknown as CancelDeps["stripe"];
    const sendEmail = vi.fn(async (message: unknown) => {
      void message;
      if (options.emailError) throw options.emailError;
    });
    const deps: CancelDeps = { db, stripe, sendEmail };
    return { deps, refundCreate, promotionUpdate, sendEmail, couponCreate, promotionCreate, stripe };
  }

  describe("who may cancel, and when (the database clock decides)", () => {
    it("cancels an order placed 59 minutes ago, refusing one placed 61 minutes ago", async () => {
      const inside = await makeOrder({ ageMinutes: 59 });
      const outside = await makeOrder({ ageMinutes: 61 });
      const { deps, refundCreate } = setup();

      expect((await cancelOrder(inside.order.id, deps)).ok).toBe(true);
      const refused = await cancelOrder(outside.order.id, deps);
      expect(refused).toEqual({
        ok: false,
        error: "Cancellation is open for 1 hour after ordering, and that time has passed for this order.",
      });
      expect(refundCreate).toHaveBeenCalledTimes(1);
      expect((await reload(outside.order.id)).fulfillmentStatus).toBe("unfulfilled");
    });

    it("ignores the server's clock", async () => {
      const { order } = await makeOrder({ ageMinutes: 30 });
      const old = await makeOrder({ ageMinutes: 90 });
      const { deps } = setup();
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(Date.now() + 3 * 60 * MINUTE); // this server believes it is 3 hours later
        expect((await cancelOrder(order.id, deps)).ok).toBe(true);
        vi.setSystemTime(Date.now() - 6 * 60 * MINUTE); // ...or 3 hours earlier than real time
        expect((await cancelOrder(old.order.id, deps)).ok).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("lets an order on hold be canceled", async () => {
      const { order } = await makeOrder({ fulfillmentStatus: "on_hold" });
      expect((await cancelOrder(order.id, setup().deps)).ok).toBe(true);
      expect((await reload(order.id)).fulfillmentStatus).toBe("canceled");
    });

    it.each([
      ["a label was bought", { shippoTransactionId: `tx_x_${run}` }, "already shipped"],
      ["a label is being bought", { labelClaimedAt: new Date() }, "started getting this order ready"],
      ["it shipped", { fulfillmentStatus: "shipped" as const }, "already shipped"],
      ["it is refunded", { paymentStatus: "refunded" as const }, "already been refunded"],
      ["it is partially refunded", { paymentStatus: "partially_refunded" as const }, "already been refunded"],
      [
        "it is an oversold order",
        { needsAttention: true, attentionReason: "Oversold: payment completed but variant 1 was out of stock." },
        "item sold out",
      ],
      ["it is already canceled", { fulfillmentStatus: "canceled" as const }, "already canceled"],
    ])("refuses when %s", async (_label, values, text) => {
      const { order, variant } = await makeOrder(values);
      const { deps, refundCreate } = setup();

      const result = await cancelOrder(order.id, deps);

      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain(text);
      expect(refundCreate).not.toHaveBeenCalled();
      expect(await stockOf(variant.id)).toBe(3);
      expect((await reload(order.id)).cancelClaimedAt).toBeNull();
    });

    it("says the order could not be found for an unknown id", async () => {
      const result = await cancelOrder(2_000_000_000, setup().deps);
      expect(result).toEqual({ ok: false, error: "That order could not be found." });
    });

    it("tells the page whether to show the button, with the time left on the database clock", async () => {
      const { order } = await makeOrder({ ageMinutes: 45 });
      const state = await getCancelState(db, order);
      expect(state.canCancel).toBe(true);
      if (state.canCancel) {
        expect(state.remainingMs).toBeGreaterThan(14 * MINUTE);
        expect(state.remainingMs).toBeLessThanOrEqual(15 * MINUTE);
      }

      const late = await makeOrder({ ageMinutes: 75 });
      expect(await getCancelState(db, late.order)).toEqual({
        canCancel: false,
        note: "Cancellation is open for 1 hour after ordering, and that time has passed for this order.",
      });

      // A canceled or shipped order needs no note: its status already says it.
      const shipped = await makeOrder({ fulfillmentStatus: "shipped" });
      expect(await getCancelState(db, shipped.order)).toEqual({ canCancel: false, note: null });
    });
  });

  describe("canceling", () => {
    it("refunds in full, cancels, restocks, switches off the code and sends one email", async () => {
      const { order, variant } = await makeOrder();
      const code = await makeCode(order.id);
      const { deps, refundCreate, promotionUpdate, sendEmail } = setup();

      const result = await cancelOrder(order.id, deps);

      expect(result.ok).toBe(true);
      expect(result.ok && result.message).toContain("$58.00");
      expect(refundCreate).toHaveBeenCalledTimes(1);
      const [params, requestOptions] = refundCreate.mock.calls[0];
      expect(params).toMatchObject({ payment_intent: order.stripePaymentIntentId, reason: "requested_by_customer" });
      // Unique across databases that share the Stripe sandbox: built from the Checkout Session id.
      expect(requestOptions).toEqual({ idempotencyKey: `customer-cancel-${order.stripeCheckoutSessionId}` });

      const saved = await reload(order.id);
      expect(saved.fulfillmentStatus).toBe("canceled");
      expect(saved.canceledAt).not.toBeNull();
      expect(saved.cancelRefundId).toBe(`re_test_${run}`);
      expect(saved.paymentStatus).toBe("paid"); // the webhook owns the payment status
      expect(await stockOf(variant.id)).toBe(5); // 3 + the 2 units that never left

      const [codeRow] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, code.id));
      expect(codeRow).toMatchObject({ active: false, deactivatedReason: "Order canceled" });
      expect(promotionUpdate).toHaveBeenCalledWith(code.stripePromotionCodeId, { active: false });

      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(sendEmail.mock.calls[0][0]).toMatchObject({
        to: "buyer@example.com",
        subject: `Your Mon Mon order MM-${order.id} is canceled`,
      });
      expect(saved.cancelEmailSentAt).not.toBeNull();
    });

    it("makes one refund, one restock and one email when clicked five times at once", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const { order, variant } = await makeOrder();
      const { deps, refundCreate, sendEmail } = setup({ refundDelayMs: 30 });

      const results = await Promise.all([1, 2, 3, 4, 5].map(() => cancelOrder(order.id, deps)));

      expect(results.filter((r) => r.ok && r.message.startsWith("Your order is canceled"))).toHaveLength(1);
      expect(refundCreate).toHaveBeenCalledTimes(1);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(await stockOf(variant.id)).toBe(5);
      expect((await reload(order.id)).fulfillmentStatus).toBe("canceled");
    });

    it("asking again after it worked is harmless", async () => {
      const { order, variant } = await makeOrder();
      const { deps, refundCreate, sendEmail } = setup();
      await cancelOrder(order.id, deps);

      expect(await cancelOrder(order.id, deps)).toEqual({ ok: true, message: "This order is already canceled." });
      expect(refundCreate).toHaveBeenCalledTimes(1);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(await stockOf(variant.id)).toBe(5);
    });

    it("releases the claim when Stripe refuses the refund, and a retry works", async () => {
      const { order, variant } = await makeOrder();
      const failing = setup({ refundError: new Error("Stripe is down") });
      vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await cancelOrder(order.id, failing.deps);

      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain("couldn't refund");
      const saved = await reload(order.id);
      expect(saved.cancelClaimedAt).toBeNull();
      expect(saved.fulfillmentStatus).toBe("unfulfilled");
      expect(await stockOf(variant.id)).toBe(3);
      expect(failing.sendEmail).not.toHaveBeenCalled();

      expect((await cancelOrder(order.id, setup().deps)).ok).toBe(true);
      vi.restoreAllMocks();
    });

    it("treats a refund that already exists at Stripe as done", async () => {
      const { order } = await makeOrder();
      const error = Object.assign(new Error("already refunded"), { code: "charge_already_refunded" });
      const { deps } = setup({ refundError: error });

      expect((await cancelOrder(order.id, deps)).ok).toBe(true);
      expect((await reload(order.id)).cancelRefundId).toBe("already_refunded");
    });

    it("keeps the cancel and still tells the customer when the email cannot be sent, and sends it on the next try", async () => {
      const { order } = await makeOrder();
      const flaky = setup({ emailError: new Error("SES is down") });
      vi.spyOn(console, "error").mockImplementation(() => {});

      expect((await cancelOrder(order.id, flaky.deps)).ok).toBe(true);
      expect((await reload(order.id)).fulfillmentStatus).toBe("canceled");
      expect((await reload(order.id)).cancelEmailSentAt).toBeNull();

      const retry = setup();
      await completeCancel(order.id, retry.deps);
      expect(retry.sendEmail).toHaveBeenCalledTimes(1);
      await completeCancel(order.id, retry.deps);
      expect(retry.sendEmail).toHaveBeenCalledTimes(1);
      vi.restoreAllMocks();
    });

    it("a dead claim (the process died before refunding) can be retried after five minutes", async () => {
      const { order } = await makeOrder();
      await testDb
        .update(orders)
        .set({ cancelClaimedAt: new Date(Date.now() - 2 * MINUTE) })
        .where(eq(orders.id, order.id));
      const fresh = await cancelOrder(order.id, setup().deps);
      expect(fresh.ok).toBe(false);
      expect(!fresh.ok && fresh.error).toContain("already being canceled");

      await testDb
        .update(orders)
        .set({ cancelClaimedAt: new Date(Date.now() - 10 * MINUTE) })
        .where(eq(orders.id, order.id));
      expect((await cancelOrder(order.id, setup().deps)).ok).toBe(true);
    });
  });

  describe("a cancel and a label purchase never both win", () => {
    const RATE = { id: "rate_ga", provider: "USPS", service: "Ground Advantage", amountCents: 550, estimatedDays: 4 };

    async function makePreset() {
      const [preset] = await testDb
        .insert(packagePresets)
        .values({ name: `${slugPrefix}-${++counter}`, lengthIn: 10, widthIn: 8, heightIn: 4, weightOz: 12.5 })
        .returning();
      return preset;
    }

    function shippoFake() {
      const buy = vi.fn(
        async (): Promise<ShippoPurchase> => ({
          transactionId: `tx_${run}_${++counter}`,
          status: "SUCCESS",
          trackingNumber: "9400100000000000000000",
          trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=1",
          labelUrl: "https://deliver.goshippo.com/label.pdf",
          messages: [],
          rateId: "rate_ga",
        }),
      );
      const shippo = {
        getRates: vi.fn(async () => [RATE]),
        getRate: vi.fn(async () => RATE),
        buyLabel: buy,
        getTransaction: vi.fn(),
      } as unknown as ShippoClient;
      return { shippo, buy };
    }

    it("refuses a label inside the cancel window, naming the time, in single and bulk buying", async () => {
      const preset = await makePreset();
      const { order } = await makeOrder({ ageMinutes: 20, packagePresetId: preset.id });
      const { shippo, buy } = shippoFake();
      const sendEmail = vi.fn(async () => {});
      const message = /^The customer can cancel this order until \d{1,2}:\d{2} [AP]M [A-Z]{3,4}\. You can buy its label after that\.$/;

      const single = await buyLabel(order.id, preset.id, { db, shippo, sendEmail });
      expect(single.ok).toBe(false);
      expect(!single.ok && single.error).toMatch(message);
      const bulk = await buyOneLabel(order.id, { db, shippo, sendEmail });
      expect(bulk.ok).toBe(false);
      expect(!bulk.ok && bulk.error).toMatch(message);
      expect(buy).not.toHaveBeenCalled();
      expect((await reload(order.id)).labelClaimedAt).toBeNull();
    });

    it("allows the label once the window has passed", async () => {
      const preset = await makePreset();
      const { order } = await makeOrder({ ageMinutes: 61, packagePresetId: preset.id });
      const { shippo, buy } = shippoFake();

      const result = await buyLabel(order.id, preset.id, { db, shippo, sendEmail: vi.fn(async () => {}) });

      expect(result.ok).toBe(true);
      expect(buy).toHaveBeenCalledTimes(1);
    });

    it("refuses a label for an order the customer is canceling", async () => {
      const preset = await makePreset();
      const { order } = await makeOrder({ ageMinutes: 61, cancelClaimedAt: new Date() });
      const { shippo, buy } = shippoFake();

      const result = await buyLabel(order.id, preset.id, { db, shippo, sendEmail: vi.fn(async () => {}) });

      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain("is canceling this order");
      expect(buy).not.toHaveBeenCalled();
    });

    it("lets exactly one win when the window closes while both are in flight", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const preset = await makePreset();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const outcomes: string[] = [];
      for (const offsetMs of [2, 5, 8, 12, 16, 20, 25, 30, 40]) {
        const { order, variant } = await makeOrder({ packagePresetId: preset.id });
        const { shippo, buy } = shippoFake();
        // The window closes `offsetMs` after this update, so the two requests below land on both
        // sides of the boundary across the runs (the update itself takes a few ms).
        await testDb
          .update(orders)
          .set({ createdAt: new Date(Date.now() - 60 * MINUTE + offsetMs) })
          .where(eq(orders.id, order.id));
        const cancelBox = setup();

        await Promise.all([
          cancelOrder(order.id, cancelBox.deps),
          buyLabel(order.id, preset.id, { db, shippo, sendEmail: vi.fn(async () => {}) }),
        ]);

        const refunded = cancelBox.refundCreate.mock.calls.length;
        const labeled = buy.mock.calls.length;
        expect(refunded + labeled, `offset ${offsetMs}`).toBeLessThanOrEqual(1);
        const saved = await reload(order.id);
        if (refunded) {
          expect(saved.fulfillmentStatus).toBe("canceled");
          expect(saved.shippoTransactionId).toBeNull();
          expect(await stockOf(variant.id)).toBe(5);
        }
        if (labeled) {
          expect(saved.fulfillmentStatus).toBe("shipped");
          expect(saved.canceledAt).toBeNull();
          expect(await stockOf(variant.id)).toBe(3);
        }
        outcomes.push(refunded ? "cancel" : labeled ? "label" : "none");
      }
      vi.restoreAllMocks();
      // Timing decides who wins each round; the point is that never both do (asserted above).
      expect(outcomes).toHaveLength(9);
    });
  });

  describe("the charge.refunded webhook", () => {
    const webhook = (d: CancelDeps) =>
      ({ ...d, stage: "development" }) as unknown as Parameters<typeof handleStripeEvent>[1];
    const chargeEvent = (paymentIntentId: string, refunded: number, amount = 5800) =>
      ({
        id: `evt_${run}`,
        type: "charge.refunded",
        data: { object: { payment_intent: paymentIntentId, amount, amount_refunded: refunded } },
      }) as unknown as Stripe.Event;

    it("finishes a cancel whose process died after the refund", async () => {
      const { order, variant } = await makeOrder({ cancelClaimedAt: new Date() }); // claimed, refund made, nothing else done
      const code = await makeCode(order.id);
      const { deps, sendEmail, promotionUpdate } = setup();
      const event = chargeEvent(order.stripePaymentIntentId as string, 5800);

      await handleStripeEvent(event, webhook(deps));

      const saved = await reload(order.id);
      expect(saved.paymentStatus).toBe("refunded");
      expect(saved.fulfillmentStatus).toBe("canceled");
      expect(saved.canceledAt).not.toBeNull();
      expect(await stockOf(variant.id)).toBe(5);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(promotionUpdate).toHaveBeenCalledWith(code.stripePromotionCodeId, { active: false });
      const [codeRow] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, code.id));
      expect(codeRow.deactivatedReason).toBe("Order canceled");

      // Stripe delivering the event again changes nothing.
      await handleStripeEvent(event, webhook(deps));
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(await stockOf(variant.id)).toBe(5);
    });

    it("does not cancel or restock an order refunded in the Stripe Dashboard, but switches its code off", async () => {
      const { order, variant } = await makeOrder();
      const code = await makeCode(order.id);
      const { deps, sendEmail, promotionUpdate } = setup();

      await handleStripeEvent(chargeEvent(order.stripePaymentIntentId as string, 5800), webhook(deps));

      const saved = await reload(order.id);
      expect(saved.paymentStatus).toBe("refunded");
      expect(saved.fulfillmentStatus).toBe("unfulfilled");
      expect(await stockOf(variant.id)).toBe(3); // refunds never restock on their own
      expect(sendEmail).not.toHaveBeenCalled();
      const [codeRow] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, code.id));
      expect(codeRow).toMatchObject({ active: false, deactivatedReason: "Order refunded" });
      expect(promotionUpdate).toHaveBeenCalledWith(code.stripePromotionCodeId, { active: false });
    });

    it("leaves the code alone on a partial refund", async () => {
      const { order } = await makeOrder();
      const code = await makeCode(order.id);
      const { deps, promotionUpdate } = setup();

      await handleStripeEvent(chargeEvent(order.stripePaymentIntentId as string, 1000), webhook(deps));

      expect((await reload(order.id)).paymentStatus).toBe("partially_refunded");
      expect(promotionUpdate).not.toHaveBeenCalled();
      const [codeRow] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, code.id));
      expect(codeRow.deactivatedReason).toBeNull();
    });

    it("keeps the payment status when switching the code off fails, and lets Stripe retry", async () => {
      const { order } = await makeOrder();
      const code = await makeCode(order.id);
      const { deps, promotionUpdate } = setup();
      vi.spyOn(console, "error").mockImplementation(() => {});
      promotionUpdate.mockRejectedValueOnce(new Error("Stripe is down"));
      const event = chargeEvent(order.stripePaymentIntentId as string, 5800);

      await expect(handleStripeEvent(event, webhook(deps))).rejects.toThrow(/could not be switched off/);
      expect((await reload(order.id)).paymentStatus).toBe("refunded");

      // The retry finishes the Stripe part.
      await handleStripeEvent(event, webhook(deps));
      expect(promotionUpdate).toHaveBeenCalledTimes(2);
      const [codeRow] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, code.id));
      expect(codeRow.deactivatedReason).toBe("Order refunded");
      vi.restoreAllMocks();
    });
  });
  describe("store credit spent on a refunded order comes back as a new code", () => {
    /** An order that paid $15 of its total with a store-credit code (or another kind of code). */
    async function makeCreditOrder(
      values: Partial<typeof orders.$inferInsert> = {},
      kind: "store_credit" | "promo" | "thank_you" = "store_credit",
    ) {
      const made = await makeOrder(values);
      const n = ++counter;
      const [spent] = await testDb
        .insert(discountCodes)
        .values({
          code: `${codePrefix}S${n}`,
          kind,
          stripePromotionCodeId: `promo_spent_${run}_${n}`,
          amountOffCents: 1500,
          maxRedemptions: 1,
          active: false,
        })
        .returning();
      await testDb
        .update(orders)
        .set({ discountCodeId: spent.id, discountCode: spent.code, discountCents: 1500 })
        .where(eq(orders.id, made.order.id));
      return { ...made, order: await reload(made.order.id), spent };
    }

    const returnedCodes = (orderId: number) =>
      testDb.select().from(discountCodes).where(eq(discountCodes.sourceOrderId, orderId));

    it("issues one replacement code, however many requests cancel at once, and names it in the email", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const { order } = await makeCreditOrder();
      const { deps, couponCreate, sendEmail } = setup({ refundDelayMs: 20 });

      await Promise.all([1, 2, 3, 4, 5].map(() => cancelOrder(order.id, deps)));
      // The webhook and a retry arrive later too.
      await completeCancel(order.id, deps);
      await completeCancel(order.id, deps);

      const codes = await returnedCodes(order.id);
      expect(codes).toHaveLength(1);
      expect(codes[0]).toMatchObject({ kind: "store_credit", amountOffCents: 1500, maxRedemptions: 1, expiresAt: null });
      expect(codes[0].code).toMatch(/^CREDIT[A-Z2-9]{8}$/);
      expect(couponCreate).toHaveBeenCalledTimes(1);
      expect((await reload(order.id)).storeCreditReturnCodeId).toBe(codes[0].id);

      expect(sendEmail).toHaveBeenCalledTimes(1);
      const email = sendEmail.mock.calls[0][0] as { html: string; text: string };
      const sentence = `We've also returned your $15.00 store credit as a new code: ${codes[0].code}.`;
      expect(email.text).toContain(sentence);
      expect(email.html).toContain(codes[0].code);
    });

    it("also works when the webhook finishes the cancel", async () => {
      const { order } = await makeCreditOrder({ cancelClaimedAt: new Date() });
      const { deps, sendEmail } = setup();

      await completeCancel(order.id, deps);

      expect(await returnedCodes(order.id)).toHaveLength(1);
      expect((sendEmail.mock.calls[0][0] as { text: string }).text).toContain("store credit as a new code: CREDIT");
    });

    it.each(["promo", "thank_you"] as const)("does not issue credit for a %s code", async (kind) => {
      const { order } = await makeCreditOrder({}, kind);
      const { deps, couponCreate, sendEmail } = setup();

      await cancelOrder(order.id, deps);

      expect(await returnedCodes(order.id)).toHaveLength(0);
      expect(couponCreate).not.toHaveBeenCalled();
      expect((sendEmail.mock.calls[0][0] as { text: string }).text).not.toContain("store credit");
    });

    it("does nothing for an order that used no code", async () => {
      const { order } = await makeOrder();
      const { deps, couponCreate } = setup();
      await cancelOrder(order.id, deps);
      expect(couponCreate).not.toHaveBeenCalled();
      expect((await reload(order.id)).needsAttention).toBe(false);
    });

    it("never blocks the refund or the email: a failure is logged and the order is flagged", async () => {
      const { order, variant } = await makeCreditOrder();
      const broken = setup({ couponError: new Error("Stripe is down") });
      vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await cancelOrder(order.id, broken.deps);

      expect(result.ok).toBe(true);
      expect(broken.refundCreate).toHaveBeenCalledTimes(1);
      expect(broken.sendEmail).toHaveBeenCalledTimes(1);
      expect((broken.sendEmail.mock.calls[0][0] as { text: string }).text).not.toContain("store credit");
      const saved = await reload(order.id);
      expect(saved.fulfillmentStatus).toBe("canceled");
      expect(saved.needsAttention).toBe(true);
      expect(saved.attentionReason).toContain("Store credit:");
      expect(await stockOf(variant.id)).toBe(5);
      expect(await returnedCodes(order.id)).toHaveLength(0);

      // A later retry (the webhook) can still issue it.
      await completeCancel(order.id, setup().deps);
      expect(await returnedCodes(order.id)).toHaveLength(1);
      vi.restoreAllMocks();
    });

    it("an oversold order gets exactly one replacement code too, named in the apology email", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const { order } = await makeCreditOrder({
        paymentStatus: "refunded",
        fulfillmentStatus: "canceled",
        needsAttention: true,
        attentionReason: `${OVERSOLD_REASON_PREFIX}: payment completed but variant 1 was out of stock.`,
      });
      const { stripe, sendEmail, refundCreate, couponCreate } = setup();
      const deps = { db, stripe: stripe as unknown as OrdersStripe, sendEmail };

      await Promise.all([1, 2, 3].map(() => finalizeOrder(order.id, deps)));
      await finalizeOrder(order.id, deps);

      // (Concurrent finalize calls each ask Stripe for the refund; its idempotency key makes them one.)
      expect(refundCreate).toHaveBeenCalled();
      const codes = await returnedCodes(order.id);
      expect(codes).toHaveLength(1);
      expect(codes[0]).toMatchObject({ kind: "store_credit", amountOffCents: 1500 });
      expect(couponCreate).toHaveBeenCalledTimes(1);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      const email = sendEmail.mock.calls[0][0] as { subject: string; text: string };
      expect(email.subject).toContain("was refunded");
      expect(email.text).toContain(`We've also returned your $15.00 store credit as a new code: ${codes[0].code}.`);
    });
  });
});
