import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, products, stockHolds, tag, variants } from "@/lib/catalog/test-db";
import { creditLeftovers, customers, discountCodes, orderItems, orders, type Db } from "@/lib/db";
import type { DiscountKind } from "@/lib/db/schema";
import { createOrder } from "./create";
import { PROMO_CODE_REUSED_REASON, PROMO_CODE_WITHOUT_ACCOUNT_REASON, recordOrderDiscount } from "./discount";
import { processCheckoutSession } from "./process";
import { buildOrderDraft, sessionOneOffCodeId, sessionPromotionCode } from "./session";
import { fakeCheckoutSession, fakeOrdersStripe } from "./test-utils";

// The thank-you offer is one row shared by every test database user, so these tests never issue
// real codes (see finalize-code.test.ts for how finalize issues one).
vi.mock("@/lib/discounts/one-time", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discounts/one-time")>()),
  issueThankYouCode: vi.fn(async () => null),
}));

// Guests may use the sitewide sale codes (./guest-codes.ts). The tests name their own codes, so the
// list is swapped for one they can add to.
const guestCodes = vi.hoisted(() => new Set<string>());
vi.mock("@/lib/discounts/guest-codes", () => ({ isGuestPromoCode: (code: string) => guestCodes.has(code.toUpperCase()) }));

describe("sessionPromotionCode", () => {
  it("reads the id, and the text when Stripe expanded it", () => {
    expect(sessionPromotionCode({ discounts: [{ coupon: "c", promotion_code: "promo_1" }] })).toEqual({
      promotionCodeId: "promo_1",
      code: null,
    });
    expect(sessionPromotionCode({ discounts: [{ promotion_code: { id: "promo_2", code: "SUMMER20" } }] })).toEqual({
      promotionCodeId: "promo_2",
      code: "SUMMER20",
    });
  });

  it.each([undefined, null, {}, { discounts: null }, { discounts: [] }, { discounts: [null] }, { discounts: [{ promotion_code: null }] }, { discounts: "x" }, { discounts: [{ promotion_code: 5 }] }])(
    "returns null instead of throwing for %j",
    (session) => {
      expect(sessionPromotionCode(session)).toBeNull();
    },
  );
});

describe("sessionOneOffCodeId", () => {
  const coupon = [{ coupon: "co_1", promotion_code: null }];

  it("reads our code id from the metadata of a session that used a one-off coupon", () => {
    expect(sessionOneOffCodeId({ metadata: { discountCodeId: "42" }, discounts: coupon })).toBe(42);
  });

  it.each([
    undefined,
    null,
    {},
    { metadata: { discountCodeId: "42" } }, // no discount on the session
    { metadata: { discountCodeId: "42" }, discounts: [] },
    { metadata: { discountCodeId: "abc" }, discounts: coupon },
    { metadata: { discountCodeId: "0" }, discounts: coupon },
    { metadata: {}, discounts: coupon },
  ])("returns null instead of throwing for %j", (session) => {
    expect(sessionOneOffCodeId(session)).toBeNull();
  });
});

describe("buildOrderDraft and sale items", () => {
  const draft = (discountCodeId?: string) => {
    const { session, lines } = fakeCheckoutSession({
      id: "cs_1",
      lines: [
        { variantId: 1, quantity: 1, onSale: true },
        { variantId: 2, quantity: 1 },
      ],
      ...(discountCodeId ? { discountCodeId } : {}),
    });
    return buildOrderDraft(discountCodeId ? { ...session, discounts: [{ coupon: "co_1" }] } : session, lines);
  };

  it("marks a sale line as not covered when the code was applied as a one-off coupon", () => {
    expect(draft("5").lines.map((l) => l.discountApplies)).toEqual([false, true]);
  });

  it("covers every line otherwise, even sale lines (promotion code or store credit)", () => {
    expect(draft().lines.map((l) => l.discountApplies)).toEqual([true, true]);
  });
});

const REUSED = /already used on an earlier order/i;
/** Either promo-code reason (the fake sessions here are also flagged for an unrelated price check). */
const PROMO_FLAGGED = /already used this promo code|promo code was used on an order with no customer/i;

describe.skipIf(!databaseUrl)("recording the discount code on an order (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-discount-${run}`;
  const sessionPrefix = `cs_test_${run}_`;
  const stage = "development" as const;
  let counter = 0;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(discountCodes).where(like(discountCodes.code, `DISC${run.toUpperCase()}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `disc-${run}-%`));
    await pool.end();
  });

  async function makeVariant() {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Discount test ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `DSC-${run}-${n}`, size: "M", color: "Black", priceCents: 2500, stock: 10 })
      .returning();
    return variant;
  }

  async function makeCode(kind: DiscountKind = "promo") {
    const n = ++counter;
    const [row] = await testDb
      .insert(discountCodes)
      .values({
        code: `DISC${run.toUpperCase()}${n}`,
        stripePromotionCodeId: `promo_${run}_${n}`,
        stripeCouponId: `coupon_${run}_${n}`,
        percentOff: 10,
        kind,
      })
      .returning();
    return row;
  }

  async function makeCustomer() {
    const n = ++counter;
    const [row] = await testDb
      .insert(customers)
      .values({ cognitoSub: `disc-${run}-${n}`, email: `disc-${run}-${n}@example.com` })
      .returning();
    return row.id;
  }

  /** Runs one paid session through the webhook path; `discounts` is what Stripe says was used. */
  async function pay(discounts: unknown, dbForRun: Db = db, customerId?: number) {
    const variant = await makeVariant();
    const sessionId = `${sessionPrefix}${++counter}`;
    const fake = fakeCheckoutSession({
      id: sessionId,
      lines: [{ variantId: variant.id, quantity: 1 }],
      ...(customerId !== undefined ? { customerId: String(customerId) } : {}),
    });
    const session = discounts === undefined ? fake.session : { ...fake.session, discounts };
    const stripe = fakeOrdersStripe([{ ...fake, session }]);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const result = await processCheckoutSession(sessionId, { db: dbForRun, stripe: stripe.stripe, sendEmail, stage });
    if (!("orderId" in result)) throw new Error(`Expected an order, got ${result.outcome}`);
    const [order] = await testDb.select().from(orders).where(eq(orders.id, result.orderId));
    return { result, order, stripe, sendEmail };
  }

  it("asks Stripe for the promotion code text along with the session", async () => {
    const { stripe } = await pay(undefined);
    expect(stripe.retrieve).toHaveBeenCalledWith(expect.any(String), {
      expand: expect.arrayContaining(["discounts.promotion_code"]),
    });
  });

  it("links the order to our row and stores the code text", async () => {
    const code = await makeCode();
    const { order, result } = await pay([{ coupon: "c", promotion_code: code.stripePromotionCodeId }]);
    expect(result.outcome).toBe("created");
    expect(order).toMatchObject({ discountCodeId: code.id, discountCode: code.code });
  });

  it("keeps the text of a code made in the Stripe Dashboard, with no row to link", async () => {
    const { order } = await pay([{ promotion_code: { id: `promo_${run}_dashboard`, code: "FROMDASHBOARD" } }]);
    expect(order).toMatchObject({ discountCodeId: null, discountCode: "FROMDASHBOARD" });
  });

  it("leaves both empty when no code was used or the code is unknown and unexpanded", async () => {
    expect((await pay(undefined)).order).toMatchObject({ discountCodeId: null, discountCode: null });
    expect((await pay([])).order).toMatchObject({ discountCodeId: null, discountCode: null });
    expect((await pay([{ promotion_code: `promo_${run}_nobody` }])).order).toMatchObject({ discountCodeId: null, discountCode: null });
  });

  it("still creates the order and sends the email when the lookup throws", async () => {
    const code = await makeCode();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "select") {
          return (...args: unknown[]) => {
            const builder = (target.select as (...a: unknown[]) => { from: (t: unknown) => unknown })(...args);
            return {
              from: (table: unknown) => {
                if (table === discountCodes) throw new Error("lookup down");
                return builder.from(table);
              },
            };
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as Db;

    const { order, result, sendEmail } = await pay([{ promotion_code: code.stripePromotionCodeId }], failing);

    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toMatchObject({
      level: "error",
      message: expect.stringContaining("Could not record the discount code"),
    });
    expect(result.outcome).toBe("created");
    expect(order).toMatchObject({ discountCodeId: null, discountCode: null, paymentStatus: "paid" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("records the same code once when the webhook is delivered twice", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const code = await makeCode();
    const variant = await makeVariant();
    const sessionId = `${sessionPrefix}${++counter}`;
    const fake = fakeCheckoutSession({ id: sessionId, lines: [{ variantId: variant.id, quantity: 1 }] });
    const session = { ...fake.session, discounts: [{ promotion_code: code.stripePromotionCodeId }] };
    const stripe = fakeOrdersStripe([{ ...fake, session }]);
    const deps = { db, stripe: stripe.stripe, sendEmail: vi.fn(async (message: unknown) => void message), stage };

    const results = await Promise.all([processCheckoutSession(sessionId, deps), processCheckoutSession(sessionId, deps)]);

    expect(results.map((r) => r.outcome).sort()).toEqual(["created", "duplicate"]);
    const rows = await testDb.select().from(orders).where(eq(orders.stripeCheckoutSessionId, sessionId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ discountCodeId: code.id, discountCode: code.code });
  });

  describe.each(["store_credit", "thank_you", "welcome"] as const)("a single-use %s code", (kind) => {
    it("is linked to the first order and not to a second one, which is flagged", async () => {
      const code = await makeCode(kind);
      const first = await pay([{ promotion_code: code.stripePromotionCodeId }]);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await pay([{ promotion_code: code.stripePromotionCodeId }]);
      logged.mockRestore();

      expect(first.order).toMatchObject({ discountCodeId: code.id, discountCode: code.code, });
      expect(first.order.attentionReason ?? "").not.toMatch(REUSED);
      expect(second.order).toMatchObject({ discountCodeId: null, discountCode: code.code });
      expect(second.order).toMatchObject({ needsAttention: true });
      expect(second.order.attentionReason).toMatch(REUSED);
      expect(second.sendEmail).toHaveBeenCalledTimes(1); // the customer still gets their confirmation
    });

    it("is idempotent for the same order, even after another order used it", async () => {
      const code = await makeCode(kind);
      const first = await pay([{ promotion_code: code.stripePromotionCodeId }]);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      await pay([{ promotion_code: code.stripePromotionCodeId }]);
      logged.mockRestore();

      const session = { id: "x", discounts: [{ promotion_code: code.stripePromotionCodeId }] };
      await recordOrderDiscount(db, first.order.id, session);
      const [again] = await testDb.select().from(orders).where(eq(orders.id, first.order.id));
      expect(again.discountCodeId).toBe(code.id);
      expect(again.attentionReason ?? "").not.toMatch(REUSED);
    });

    it("lets exactly one of two orders recorded at the same moment claim it", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const code = await makeCode(kind);
      const orderIds: number[] = [];
      for (let i = 0; i < 2; i++) {
        const variant = await makeVariant();
        const sessionId = `${sessionPrefix}${++counter}`;
        const fake = fakeCheckoutSession({ id: sessionId, lines: [{ variantId: variant.id, quantity: 1 }] });
        orderIds.push((await createOrder(buildOrderDraft(fake.session, fake.lines), db)).orderId);
      }
      const session = { discounts: [{ promotion_code: code.stripePromotionCodeId }] };
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      await Promise.all(orderIds.map((id) => recordOrderDiscount(db, id, session)));
      logged.mockRestore();

      const rows = await testDb.select().from(orders).where(inArray(orders.id, orderIds));
      expect(rows.filter((r) => r.discountCodeId === code.id)).toHaveLength(1);
      expect(rows.filter((r) => REUSED.test(r.attentionReason ?? ""))).toHaveLength(1);
      expect(rows.every((r) => r.discountCode === code.code)).toBe(true);
    });

    it("appends to an existing attention reason instead of replacing it", async () => {
      const code = await makeCode(kind);
      await pay([{ promotion_code: code.stripePromotionCodeId }]);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await pay([{ promotion_code: code.stripePromotionCodeId }]);
      logged.mockRestore();
      await testDb.update(orders).set({ discountCode: null, discountCodeId: null, attentionReason: "Earlier problem." }).where(eq(orders.id, second.order.id));

      logged.mockImplementation(() => {});
      await recordOrderDiscount(db, second.order.id, { discounts: [{ promotion_code: code.stripePromotionCodeId }] });
      const [row] = await testDb.select().from(orders).where(eq(orders.id, second.order.id));
      expect(row.attentionReason).toMatch(/^Earlier problem\. .*already used on an earlier order/i);
    });
  });

  describe("a promo code (once per account)", () => {
    const promoUsed = (code: { stripePromotionCodeId: string | null }) => [{ promotion_code: code.stripePromotionCodeId }];

    it("links and does not flag a customer's first order, and lets other customers use it too", async () => {
      const code = await makeCode("promo");
      const a = await pay(promoUsed(code), db, await makeCustomer());
      const b = await pay(promoUsed(code), db, await makeCustomer());
      for (const { order } of [a, b]) {
        expect(order).toMatchObject({ discountCodeId: code.id, discountCode: code.code });
        expect(order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
      }
    });

    it("records but flags a second order from the same customer", async () => {
      const code = await makeCode("promo");
      const customerId = await makeCustomer();
      const first = await pay(promoUsed(code), db, customerId);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await pay(promoUsed(code), db, customerId);
      logged.mockRestore();

      expect(first.order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
      expect(second.order).toMatchObject({ discountCodeId: code.id, discountCode: code.code, needsAttention: true });
      expect(second.order.attentionReason).toContain(PROMO_CODE_REUSED_REASON);
      expect(second.sendEmail).toHaveBeenCalledTimes(1); // the customer still gets their confirmation
    });

    it("does not count an earlier order that was canceled and refunded", async () => {
      const code = await makeCode("promo");
      const customerId = await makeCustomer();
      const first = await pay(promoUsed(code), db, customerId);
      await testDb
        .update(orders)
        .set({ paymentStatus: "refunded", fulfillmentStatus: "canceled" })
        .where(eq(orders.id, first.order.id));
      const second = await pay(promoUsed(code), db, customerId);
      expect(second.order.discountCodeId).toBe(code.id);
      expect(second.order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
    });

    it("does not flag a sitewide sale code on an order with no customer", async () => {
      const code = await makeCode("promo");
      guestCodes.add(code.code.toUpperCase());
      const { order } = await pay(promoUsed(code));
      expect(order).toMatchObject({ discountCodeId: code.id, discountCode: code.code });
      expect(order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
    });

    it("flags a promo code on an order with no customer, and keeps the code", async () => {
      const code = await makeCode("promo");
      const { order } = await pay(promoUsed(code));
      expect(order).toMatchObject({ discountCodeId: code.id, discountCode: code.code, needsAttention: true });
      expect(order.attentionReason).toContain(PROMO_CODE_WITHOUT_ACCOUNT_REASON);
    });

    it("appends to an existing attention reason and ignores a repeated webhook", async () => {
      const code = await makeCode("promo");
      const customerId = await makeCustomer();
      await pay(promoUsed(code), db, customerId);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await pay(promoUsed(code), db, customerId);
      await testDb.update(orders).set({ attentionReason: "Earlier problem." }).where(eq(orders.id, second.order.id));

      // Already recorded: a repeat changes nothing.
      await recordOrderDiscount(db, second.order.id, { discounts: promoUsed(code) });
      const [again] = await testDb.select().from(orders).where(eq(orders.id, second.order.id));
      expect(again.attentionReason).toBe("Earlier problem.");

      await testDb.update(orders).set({ discountCode: null, discountCodeId: null }).where(eq(orders.id, second.order.id));
      await recordOrderDiscount(db, second.order.id, { discounts: promoUsed(code) });
      logged.mockRestore();
      const [appended] = await testDb.select().from(orders).where(eq(orders.id, second.order.id));
      expect(appended.attentionReason).toBe(`Earlier problem. ${PROMO_CODE_REUSED_REASON}`);
    });

    it(
      "lets exactly one of one customer's two orders recorded at the same moment go unflagged",
      { timeout: CONCURRENT_TEST_TIMEOUT_MS },
      async () => {
        const code = await makeCode("promo");
        const customerId = await makeCustomer();
        const orderIds: number[] = [];
        for (let i = 0; i < 2; i++) {
          const variant = await makeVariant();
          const sessionId = `${sessionPrefix}${++counter}`;
          const fake = fakeCheckoutSession({
            id: sessionId,
            lines: [{ variantId: variant.id, quantity: 1 }],
            customerId: String(customerId),
          });
          orderIds.push((await createOrder(buildOrderDraft(fake.session, fake.lines), db)).orderId);
        }
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        await Promise.all(orderIds.map((id) => recordOrderDiscount(db, id, { discounts: promoUsed(code) })));
        logged.mockRestore();

        const rows = await testDb.select().from(orders).where(inArray(orders.id, orderIds));
        expect(rows.every((r) => r.discountCodeId === code.id)).toBe(true);
        expect(rows.filter((r) => r.attentionReason?.includes(PROMO_CODE_REUSED_REASON))).toHaveLength(1);
      },
    );

    it("does not touch a code made in the Stripe Dashboard (no row to check)", async () => {
      const { order } = await pay([{ promotion_code: { id: `promo_${run}_dash2`, code: "DASHONLY" } }], db, await makeCustomer());
      expect(order).toMatchObject({ discountCodeId: null, discountCode: "DASHONLY" });
      expect(order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
    });
  });

  describe("a code reserved by checkout whose reservation lapsed, so two orders were created with it", () => {
    /** A paid session whose hold carries the reservation, as createOrder will see it. */
    async function payReserved(code: { id: number; stripePromotionCodeId: string | null }) {
      const variant = await makeVariant();
      const sessionId = `${sessionPrefix}${++counter}`;
      const [hold] = await testDb
        .insert(stockHolds)
        .values({
          variantId: variant.id,
          quantity: 1,
          stripeCheckoutSessionId: sessionId,
          expiresAt: new Date(Date.now() + 60_000),
          discountCodeId: code.id,
        })
        .returning();
      const fake = fakeCheckoutSession({
        id: sessionId,
        holdIds: [hold.id],
        lines: [{ variantId: variant.id, quantity: 1 }],
      });
      const session = { ...fake.session, discounts: [{ promotion_code: code.stripePromotionCodeId }] };
      const stripe = fakeOrdersStripe([{ ...fake, session }]);
      const sendEmail = vi.fn(async (message: unknown) => void message);
      const result = await processCheckoutSession(sessionId, { db, stripe: stripe.stripe, sendEmail, stage });
      if (!("orderId" in result)) throw new Error(`Expected an order, got ${result.outcome}`);
      const [order] = await testDb.select().from(orders).where(eq(orders.id, result.orderId));
      return order;
    }

    it("links exactly one order and flags the other, unlinked and with no leftover credit", async () => {
      const [code] = await testDb
        .insert(discountCodes)
        .values({
          code: `DISC${run.toUpperCase()}${++counter}`,
          kind: "store_credit",
          stripePromotionCodeId: `promo_${run}_${counter}`,
          stripeCouponId: `coupon_${run}_${counter}`,
          amountOffCents: 100_000, // far more than the order, so a linked order would earn leftover credit
          maxRedemptions: 1,
        })
        .returning();
      const first = await payReserved(code);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await payReserved(code);
      logged.mockRestore();

      expect(first.discountCodeId).toBe(code.id);
      expect(first.attentionReason ?? "").not.toMatch(REUSED);
      expect(second).toMatchObject({ discountCodeId: null, discountCode: code.code, needsAttention: true });
      expect(second.attentionReason).toMatch(REUSED);
      const linked = await testDb.select({ id: orders.id }).from(orders).where(eq(orders.discountCodeId, code.id));
      expect(linked.map((o) => o.id)).toEqual([first.id]);
      expect(await testDb.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, second.id))).toHaveLength(0);
    });
  });

  describe("a one-off coupon (a cart with sale items and a code that skips them)", () => {
    /** One paid session: a sale line and a full-price line, discounted by a coupon carrying our code id. */
    async function payWithCoupon(code: { id: number }, customerId?: number) {
      const sale = await makeVariant();
      const full = await makeVariant();
      const sessionId = `${sessionPrefix}${++counter}`;
      const fake = fakeCheckoutSession({
        id: sessionId,
        lines: [
          { variantId: sale.id, quantity: 1, onSale: true },
          { variantId: full.id, quantity: 1 },
        ],
        discountCodeId: String(code.id),
        ...(customerId !== undefined ? { customerId: String(customerId) } : {}),
      });
      // No promotion_code anywhere: Stripe only knows the coupon.
      const session = { ...fake.session, discounts: [{ coupon: "co_oneoff", promotion_code: null }] };
      const stripe = fakeOrdersStripe([{ ...fake, session }]);
      const sendEmail = vi.fn(async (message: unknown) => void message);
      const result = await processCheckoutSession(sessionId, { db, stripe: stripe.stripe, sendEmail, stage });
      if (!("orderId" in result)) throw new Error(`Expected an order, got ${result.outcome}`);
      const [order] = await testDb.select().from(orders).where(eq(orders.id, result.orderId));
      const items = await testDb.select().from(orderItems).where(eq(orderItems.orderId, result.orderId)).orderBy(orderItems.id);
      return { order, items };
    }

    it("records a promo code on the order with no promotion code on the session, without flagging it", async () => {
      const code = await makeCode("promo");
      const { order } = await payWithCoupon(code, await makeCustomer());
      expect(order).toMatchObject({ discountCodeId: code.id, discountCode: code.code });
      expect(order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
    });

    it("counts the use: the same customer's second order with the code is flagged", async () => {
      const code = await makeCode("promo");
      const customerId = await makeCustomer();
      const first = await payWithCoupon(code, customerId);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await payWithCoupon(code, customerId);
      logged.mockRestore();
      expect(first.order.attentionReason ?? "").not.toMatch(PROMO_FLAGGED);
      expect(second.order.attentionReason).toContain(PROMO_CODE_REUSED_REASON);
    });

    it("burns a single-use code: a second order is not linked and is flagged", async () => {
      const code = await makeCode("thank_you");
      const first = await payWithCoupon(code);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const second = await payWithCoupon(code);
      logged.mockRestore();
      expect(first.order).toMatchObject({ discountCodeId: code.id });
      expect(second.order).toMatchObject({ discountCodeId: null, needsAttention: true });
      expect(second.order.attentionReason).toMatch(REUSED);
    });

    it("saves which lines the discount covered, for returns", async () => {
      const code = await makeCode("promo");
      const { items } = await payWithCoupon(code, await makeCustomer());
      expect(items.map((i) => i.discountApplies)).toEqual([false, true]);
    });

    it("ignores a session whose metadata names a code that does not exist", async () => {
      const { order } = await payWithCoupon({ id: 2_000_000_000 });
      expect(order).toMatchObject({ discountCodeId: null, discountCode: null });
    });
  });
});
