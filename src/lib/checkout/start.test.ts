import { afterAll, describe, expect, it, vi } from "vitest";
import { eq, inArray, like } from "drizzle-orm";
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
import { customers, discountCodes, orders, type Db } from "@/lib/db";
import { DISCOUNT_INVALID_MESSAGE, DISCOUNT_SIGN_IN_MESSAGE } from "@/lib/discounts/code";
import { DISCOUNT_SALE_MESSAGE } from "@/lib/discounts/sale";
import { MAX_HELD_UNITS_PER_CLIENT } from "@/lib/rate-limit/limits";
import { STORE_CONFIG } from "@/lib/store-config";
import { reserveStock } from "./holds";
import { abandonCheckoutSession, startCheckout, type CheckoutStripe } from "./start";

// These tests commit real rows (concurrent transactions cannot share a rolled-back
// one), so everything is tagged and deleted again in afterAll.
describe.skipIf(!databaseUrl)("checkout stock holds (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-checkout-${run}`;
  const baseUrl = "https://shop.example.com";

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `cs_test_start_${run}_%`));
    await testDb.delete(discountCodes).where(like(discountCodes.code, `START${run.toUpperCase()}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `start-${run}-%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  let counter = 0;
  async function makeVariant(options: {
    stock: number;
    priceCents?: number;
    taxCode?: string;
    active?: boolean;
    /** Makes the variant a sale item: priceCents is the sale price. */
    compareAtCents?: number;
    /** Puts the product in the Women cut (a set) or the Dog cut (a bandana) for the free bandana offer. */
    cut?: "women" | "dog";
  }) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({
        slug: `${slugPrefix}-${n}`,
        name: `Checkout test ${n}`,
        status: "active",
        ...(options.taxCode ? { stripeTaxCode: options.taxCode } : {}),
      })
      .returning();
    if (options.cut) {
      const [cut] = await testDb.select().from(collections).where(eq(collections.slug, options.cut));
      await testDb.insert(productCollections).values({ productId: product.id, collectionId: cut.id });
    }
    const [variant] = await testDb
      .insert(variants)
      .values({
        productId: product.id,
        sku: `CHK-${run}-${n}`,
        size: "M",
        color: "Black",
        priceCents: options.priceCents ?? 2500,
        compareAtCents: options.compareAtCents ?? null,
        stock: options.stock,
        active: options.active ?? true,
      })
      .returning();
    return variant;
  }

  const holdsFor = (variantIds: number[]) =>
    testDb.select().from(stockHolds).where(inArray(stockHolds.variantId, variantIds));

  function fakeStripe(options: { fail?: boolean; noUrl?: boolean; status?: string } = {}) {
    const create = vi.fn(async (params: unknown) => {
      void params;
      if (options.fail) throw new Error("stripe is down");
      return {
        id: `cs_test_${tag()}${tag()}`,
        url: options.noUrl ? null : "https://checkout.stripe.test/pay/abc",
      };
    });
    const retrieve = vi.fn(async () => ({ status: options.status ?? "open" }));
    const expire = vi.fn(async () => ({ status: "expired" }));
    const couponCreate = vi.fn(async (params: unknown) => {
      void params;
      return { id: `co_test_${tag()}` };
    });
    const couponDel = vi.fn(async (id: string) => ({ id, deleted: true }));
    const stripe = {
      checkout: { sessions: { create, retrieve, expire } },
      coupons: { create: couponCreate, del: couponDel },
    };
    return { stripe: stripe as unknown as CheckoutStripe, create, retrieve, expire, couponCreate, couponDel };
  }

  it("creates one active hold per line and stamps the session id", async () => {
    const a = await makeVariant({ stock: 5 });
    const b = await makeVariant({ stock: 3 });
    const { stripe, create } = fakeStripe();

    const result = await startCheckout(
      [
        { variantId: a.id, quantity: 2 },
        { variantId: b.id, quantity: 1 },
      ],
      { db, stripe, baseUrl, stage: "development" },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(create).toHaveBeenCalledTimes(1);
    const holds = await holdsFor([a.id, b.id]);
    expect(holds).toHaveLength(2);
    for (const hold of holds) {
      expect(hold.status).toBe("active");
      expect(hold.stripeCheckoutSessionId).toBe(result.sessionId);
      const minutes = (hold.expiresAt.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(STORE_CONFIG.holdMinutes - 1);
      expect(minutes).toBeLessThanOrEqual(STORE_CONFIG.holdMinutes);
    }
    expect(holds.find((h) => h.variantId === a.id)?.quantity).toBe(2);

    // On-hand stock is untouched until payment (Phase 5).
    const [after] = await testDb.select().from(variants).where(eq(variants.id, a.id));
    expect(after.stock).toBe(5);
  });

  it("passes the signed-in customer's email and id to Stripe", async () => {
    const v = await makeVariant({ stock: 4 });
    const { stripe, create } = fakeStripe();

    await startCheckout([{ variantId: v.id, quantity: 1 }], {
      db,
      stripe,
      baseUrl,
      stage: "development",
      customer: { id: 77, email: "pat@example.com" },
    });

    const params = create.mock.calls[0][0] as {
      customer_email?: string;
      metadata: Record<string, string>;
    };
    expect(params.customer_email).toBe("pat@example.com");
    expect(params.metadata.customerId).toBe("77");
  });

  describe("the free bandana", () => {
    type Params = {
      line_items: {
        quantity: number;
        price_data: {
          unit_amount: number;
          product_data: { description: string; metadata: Record<string, string> };
        };
      }[];
      discounts?: unknown;
      shipping_options: { shipping_rate_data: { fixed_amount: { amount: number } } }[];
    };
    const paramsOf = (create: ReturnType<typeof fakeStripe>["create"]) => create.mock.calls[0][0] as Params;
    const set = (stock = 5, priceCents = 6800, compareAtCents?: number) =>
      makeVariant({ stock, priceCents, compareAtCents, cut: "women" });
    const bandana = (stock = 5, priceCents = 1800, compareAtCents?: number) =>
      makeVariant({ stock, priceCents, compareAtCents, cut: "dog" });

    it("splits one bandana off into a $0 line and keeps the rest at the regular price, and holds the whole quantity", async () => {
      const a = await set();
      const b = await bandana();
      const { stripe, create } = fakeStripe();

      const result = await startCheckout(
        [
          { variantId: a.id, quantity: 2 },
          { variantId: b.id, quantity: 3 },
        ],
        { db, stripe, baseUrl, stage: "development" },
      );

      expect(result.ok).toBe(true);
      const lines = paramsOf(create).line_items;
      expect(lines.map((l) => [l.quantity, l.price_data.unit_amount])).toEqual([
        [2, 6800],
        [1, 0],
        [2, 1800],
      ]);
      expect(lines[1].price_data.product_data).toMatchObject({
        description: "Black / M (free with two sets)",
        metadata: { variantId: String(b.id), freeBandana: "1" },
      });
      expect(lines[2].price_data.product_data.metadata).toEqual({ variantId: String(b.id) });
      // Stock is held for all three bandanas, not two.
      const holds = await holdsFor([a.id, b.id]);
      expect(holds).toHaveLength(2);
      expect(holds.find((h) => h.variantId === b.id)?.quantity).toBe(3);
      expect(holds.find((h) => h.variantId === a.id)?.quantity).toBe(2);
    });

    it("gives one free bandana, not two, for four sets", async () => {
      const a = await set();
      const b = await bandana();
      const { stripe, create } = fakeStripe();
      await startCheckout(
        [
          { variantId: a.id, quantity: 4 },
          { variantId: b.id, quantity: 1 },
        ],
        { db, stripe, baseUrl, stage: "development" },
      );
      expect(paramsOf(create).line_items.map((l) => [l.quantity, l.price_data.unit_amount])).toEqual([
        [4, 6800],
        [1, 0],
      ]);
    });

    it("charges the regular price with one set, or with bandanas alone", async () => {
      const a = await set();
      const b = await bandana();
      const one = fakeStripe();
      await startCheckout(
        [
          { variantId: a.id, quantity: 1 },
          { variantId: b.id, quantity: 1 },
        ],
        { db, stripe: one.stripe, baseUrl, stage: "development" },
      );
      expect(paramsOf(one.create).line_items.map((l) => l.price_data.unit_amount)).toEqual([6800, 1800]);

      const alone = fakeStripe();
      await startCheckout([{ variantId: b.id, quantity: 2 }], {
        db,
        stripe: alone.stripe,
        baseUrl,
        stage: "development",
      });
      expect(paramsOf(alone.create).line_items.map((l) => [l.quantity, l.price_data.unit_amount])).toEqual([[2, 1800]]);
    });

    it("makes the highest-priced bandana the free one and keeps a sale bandana's own sale price", async () => {
      const a = await set();
      const full = await bandana(5, 1800);
      const sale = await bandana(5, 1530, 1800);
      const { stripe, create } = fakeStripe();
      await startCheckout(
        [
          { variantId: a.id, quantity: 2 },
          { variantId: sale.id, quantity: 1 },
          { variantId: full.id, quantity: 1 },
        ],
        { db, stripe, baseUrl, stage: "development" },
      );
      const lines = paramsOf(create).line_items;
      expect(lines.map((l) => [l.price_data.product_data.metadata.variantId, l.quantity, l.price_data.unit_amount])).toEqual([
        [String(a.id), 2, 6800],
        [String(sale.id), 1, 1530],
        [String(full.id), 1, 0],
      ]);
      expect(lines[1].price_data.product_data.metadata).toEqual({ variantId: String(sale.id), onSale: "1" });
    });

    it("counts free shipping on what is charged: the free bandana adds nothing", async () => {
      const a = await set(5, 7400); // two sets = $148, just under the $150 threshold
      const b = await bandana();
      const under = fakeStripe();
      await startCheckout(
        [
          { variantId: a.id, quantity: 2 },
          { variantId: b.id, quantity: 1 },
        ],
        { db, stripe: under.stripe, baseUrl, stage: "development" },
      );
      expect(paramsOf(under.create).shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(
        STORE_CONFIG.shippingFlatRateCents,
      );
      // A second bandana at the regular price ($18) tips it over: $166.
      const over = fakeStripe();
      await startCheckout(
        [
          { variantId: a.id, quantity: 2 },
          { variantId: b.id, quantity: 2 },
        ],
        { db, stripe: over.stripe, baseUrl, stage: "development" },
      );
      expect(paramsOf(over.create).shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(0);
    });

    describe("with a discount code", () => {
      async function promo(percentOff: number) {
        const n = ++counter;
        const [row] = await testDb
          .insert(discountCodes)
          .values({
            code: `START${run.toUpperCase()}${n}`,
            kind: "promo",
            stripePromotionCodeId: `promo_start_${run}_${n}`,
            stripeCouponId: `coupon_start_${run}_${n}`,
            percentOff,
          })
          .returning();
        return row;
      }
      async function customer() {
        const n = ++counter;
        const [row] = await testDb
          .insert(customers)
          .values({ cognitoSub: `start-${run}-${n}`, email: `start-${run}-${n}@example.com` })
          .returning();
        return { id: row.id, email: row.email };
      }

      it("reaches the sets that are not on sale and never the free bandana, via a one-off coupon on a mixed cart", async () => {
        const saleSet = await set(5, 9180, 10800);
        const fullSet = await set(5, 6800);
        const b = await bandana();
        const code = await promo(10);
        const { stripe, create, couponCreate } = fakeStripe();

        const result = await startCheckout(
          [
            { variantId: saleSet.id, quantity: 1 },
            { variantId: fullSet.id, quantity: 1 },
            { variantId: b.id, quantity: 2 },
          ],
          { db, stripe, baseUrl, stage: "development", customer: await customer(), discountCode: code.code },
        );

        expect(result.ok).toBe(true);
        // 10% of the one full-price set ($68) and the one paid bandana ($18): $8.60. The sale set is left out.
        expect(couponCreate.mock.calls[0][0]).toMatchObject({ amount_off: 860 });
        const params = paramsOf(create);
        expect(params.discounts).toEqual([{ coupon: (await couponCreate.mock.results[0].value).id }]);
        expect(params.line_items.map((l) => [l.quantity, l.price_data.unit_amount])).toEqual([
          [1, 9180],
          [1, 6800],
          [1, 0],
          [1, 1800],
        ]);
        // $91.80 + $68 + $0 + $18 = $177.80, less $8.60: free shipping.
        expect(params.shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(0);
      });

      it("counts free shipping after the code, with the free bandana adding nothing", async () => {
        const a = await set(5, 5900); // $118 for two
        const b = await bandana();
        const code = await promo(10);
        const { stripe, create, couponCreate } = fakeStripe();
        await startCheckout(
          [
            { variantId: a.id, quantity: 2 },
            { variantId: b.id, quantity: 1 },
          ],
          { db, stripe, baseUrl, stage: "development", customer: await customer(), discountCode: code.code },
        );
        // Nothing is on sale: Stripe's own promotion code, which leaves the $0 line at $0.
        expect(couponCreate).not.toHaveBeenCalled();
        expect(paramsOf(create).discounts).toEqual([{ promotion_code: code.stripePromotionCodeId }]);
        expect(paramsOf(create).shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(
          STORE_CONFIG.shippingFlatRateCents,
        );
      });

      it("says the code reaches nothing when the sets are all on sale, even with the free bandana beside them", async () => {
        const saleSet = await set(5, 9180, 10800);
        const b = await bandana();
        const code = await promo(10);
        const { stripe, create } = fakeStripe();
        const result = await startCheckout(
          [
            { variantId: saleSet.id, quantity: 2 },
            { variantId: b.id, quantity: 1 },
          ],
          { db, stripe, baseUrl, stage: "development", customer: await customer(), discountCode: code.code },
        );
        expect(result).toEqual({ ok: false, reason: "discount", message: DISCOUNT_SALE_MESSAGE });
        expect(create).not.toHaveBeenCalled();
        expect((await holdsFor([saleSet.id, b.id])).length).toBe(0);
      });
    });
  });

  describe("a discount code from the cart", () => {
    async function makeCode(kind: "promo" | "thank_you" | "store_credit", overrides: Partial<typeof discountCodes.$inferInsert> = {}) {
      const n = ++counter;
      const [row] = await testDb
        .insert(discountCodes)
        .values({
          code: `START${run.toUpperCase()}${n}`,
          kind,
          stripePromotionCodeId: `promo_start_${run}_${n}`,
          stripeCouponId: `coupon_start_${run}_${n}`,
          percentOff: 10,
          ...overrides,
        })
        .returning();
      return row;
    }
    async function makeCustomer() {
      const n = ++counter;
      const [row] = await testDb
        .insert(customers)
        .values({ cognitoSub: `start-${run}-${n}`, email: `start-${run}-${n}@example.com` })
        .returning();
      return { id: row.id, email: row.email };
    }

    it("is checked again and passed to Stripe as a discount, with no code box on the Stripe page", async () => {
      const v = await makeVariant({ stock: 4 });
      const code = await makeCode("promo");
      const customer = await makeCustomer();
      const { stripe, create } = fakeStripe();

      const result = await startCheckout([{ variantId: v.id, quantity: 1 }], {
        db,
        stripe,
        baseUrl,
        stage: "development",
        customer,
        discountCode: code.code.toLowerCase(),
      });

      expect(result.ok).toBe(true);
      const params = create.mock.calls[0][0] as Record<string, unknown>;
      expect(params.discounts).toEqual([{ promotion_code: code.stripePromotionCodeId }]);
      expect(params).not.toHaveProperty("allow_promotion_codes");
    });

    it("sends neither discounts nor a code box when no code was applied", async () => {
      const v = await makeVariant({ stock: 4 });
      const { stripe, create } = fakeStripe();
      await startCheckout([{ variantId: v.id, quantity: 1 }], { db, stripe, baseUrl, stage: "development" });
      const params = create.mock.calls[0][0] as Record<string, unknown>;
      expect(params).not.toHaveProperty("discounts");
      expect(params).not.toHaveProperty("allow_promotion_codes");
    });

    it("lets a guest check out with a single-use code", async () => {
      const v = await makeVariant({ stock: 4 });
      const code = await makeCode("store_credit", { percentOff: null, amountOffCents: 1500, maxRedemptions: 1 });
      const { stripe, create } = fakeStripe();
      const result = await startCheckout([{ variantId: v.id, quantity: 1 }], {
        db, stripe, baseUrl, stage: "development", discountCode: code.code,
      });
      expect(result.ok).toBe(true);
      expect((create.mock.calls[0][0] as { discounts: unknown }).discounts).toEqual([
        { promotion_code: code.stripePromotionCodeId },
      ]);
    });

    describe("on a cart with sale items", () => {
      const sessionParams = (create: ReturnType<typeof fakeStripe>["create"]) =>
        create.mock.calls[0][0] as {
          discounts?: unknown;
          metadata: Record<string, string>;
          shipping_options: { shipping_rate_data: { fixed_amount: { amount: number } } }[];
        };

      it("makes a one-off coupon for the full-price items only and sends it instead of the promotion code", async () => {
        const saleItem = await makeVariant({ stock: 4, priceCents: 9180, compareAtCents: 10800 });
        const tee = await makeVariant({ stock: 4, priceCents: 2800 });
        const code = await makeCode("promo"); // 10% off
        const customer = await makeCustomer();
        const { stripe, create, couponCreate } = fakeStripe();

        const result = await startCheckout(
          [
            { variantId: saleItem.id, quantity: 1 },
            { variantId: tee.id, quantity: 2 },
          ],
          { db, stripe, baseUrl, stage: "development", customer, discountCode: code.code },
        );

        expect(result.ok).toBe(true);
        // 10% of the two $28 tees ($56), not of the $147.80 cart.
        expect(couponCreate).toHaveBeenCalledTimes(1);
        expect(couponCreate.mock.calls[0][0]).toEqual({
          amount_off: 560,
          currency: "usd",
          duration: "once",
          max_redemptions: 1,
          name: code.code,
          metadata: { discountCodeId: String(code.id) },
        });
        const couponId = (await couponCreate.mock.results[0].value).id;
        const params = sessionParams(create);
        expect(params.discounts).toEqual([{ coupon: couponId }]);
        expect(params.metadata.discountCodeId).toBe(String(code.id));
        // The sale item is still charged its sale price.
        const prices = (create.mock.calls[0][0] as { line_items: { price_data: { unit_amount: number } }[] }).line_items.map(
          (l) => l.price_data.unit_amount,
        );
        expect(prices).toEqual([9180, 2800]);
      });

      it("caps an amount-off code at the full-price subtotal", async () => {
        const saleItem = await makeVariant({ stock: 4, priceCents: 9180, compareAtCents: 10800 });
        const tee = await makeVariant({ stock: 4, priceCents: 2800 });
        const code = await makeCode("thank_you", { percentOff: null, amountOffCents: 5000 });
        const { stripe, couponCreate } = fakeStripe();

        await startCheckout(
          [
            { variantId: saleItem.id, quantity: 1 },
            { variantId: tee.id, quantity: 1 },
          ],
          { db, stripe, baseUrl, stage: "development", discountCode: code.code },
        );
        expect(couponCreate.mock.calls[0][0]).toMatchObject({ amount_off: 2800 });
      });

      it("counts free shipping on the corrected total, the same total the cart shows", async () => {
        const saleItem = await makeVariant({ stock: 4, priceCents: 9180, compareAtCents: 10800 });
        const tee = await makeVariant({ stock: 4, priceCents: 2800 });
        const code = await makeCode("promo", { percentOff: 30 });
        const customer = await makeCustomer();
        const { stripe, create } = fakeStripe();
        await startCheckout(
          [
            { variantId: saleItem.id, quantity: 1 },
            { variantId: tee.id, quantity: 3 },
          ],
          { db, stripe, baseUrl, stage: "development", customer, discountCode: code.code },
        );
        // $175.80 - 30% of $84 ($25.20) = $150.60: free. Off the whole cart it would be $123.06.
        expect(sessionParams(create).shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(0);
      });

      it("keeps today's promotion code when nothing in the cart is on sale", async () => {
        const tee = await makeVariant({ stock: 4, priceCents: 2800 });
        const code = await makeCode("promo");
        const customer = await makeCustomer();
        const { stripe, create, couponCreate } = fakeStripe();
        await startCheckout([{ variantId: tee.id, quantity: 1 }], {
          db, stripe, baseUrl, stage: "development", customer, discountCode: code.code,
        });
        expect(couponCreate).not.toHaveBeenCalled();
        expect(sessionParams(create).discounts).toEqual([{ promotion_code: code.stripePromotionCodeId }]);
        expect(sessionParams(create).metadata).not.toHaveProperty("discountCodeId");
      });

      it("lets a store-credit code cover the whole cart, sale items included, as a promotion code", async () => {
        const saleItem = await makeVariant({ stock: 4, priceCents: 9180, compareAtCents: 10800 });
        const tee = await makeVariant({ stock: 4, priceCents: 2800 });
        const code = await makeCode("store_credit", { percentOff: null, amountOffCents: 5000, maxRedemptions: 1 });
        const { stripe, create, couponCreate } = fakeStripe();
        const cart = [
          { variantId: saleItem.id, quantity: 1 },
          { variantId: tee.id, quantity: 1 },
        ];
        expect((await startCheckout(cart, { db, stripe, baseUrl, stage: "development", discountCode: code.code })).ok).toBe(true);
        expect(couponCreate).not.toHaveBeenCalled();
        expect(sessionParams(create).discounts).toEqual([{ promotion_code: code.stripePromotionCodeId }]);

        // Also when every item is on sale.
        const allSale = fakeStripe();
        const second = await makeCode("store_credit", { percentOff: null, amountOffCents: 5000, maxRedemptions: 1 });
        const result = await startCheckout([{ variantId: saleItem.id, quantity: 1 }], {
          db, stripe: allSale.stripe, baseUrl, stage: "development", discountCode: second.code,
        });
        expect(result.ok).toBe(true);
      });

      it("tells the shopper, and holds nothing, when the cart is all sale items", async () => {
        const a = await makeVariant({ stock: 4, priceCents: 9180, compareAtCents: 10800 });
        const b = await makeVariant({ stock: 4, priceCents: 5440, compareAtCents: 6400 });
        const code = await makeCode("promo");
        const customer = await makeCustomer();
        const { stripe, create, couponCreate } = fakeStripe();
        const result = await startCheckout(
          [
            { variantId: a.id, quantity: 1 },
            { variantId: b.id, quantity: 1 },
          ],
          { db, stripe, baseUrl, stage: "development", customer, discountCode: code.code },
        );
        expect(result).toEqual({ ok: false, reason: "discount", message: DISCOUNT_SALE_MESSAGE });
        expect(create).not.toHaveBeenCalled();
        expect(couponCreate).not.toHaveBeenCalled();
        expect(await holdsFor([a.id, b.id])).toHaveLength(0);
      });

      it("deletes the coupon and frees the holds when the session can't be created", async () => {
        const saleItem = await makeVariant({ stock: 4, priceCents: 9180, compareAtCents: 10800 });
        const tee = await makeVariant({ stock: 4, priceCents: 2800 });
        const code = await makeCode("promo");
        const customer = await makeCustomer();
        const { stripe, couponCreate, couponDel, create } = fakeStripe();
        create.mockRejectedValueOnce(new Error("stripe is down"));
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        const result = await startCheckout(
          [
            { variantId: saleItem.id, quantity: 1 },
            { variantId: tee.id, quantity: 1 },
          ],
          { db, stripe, baseUrl, stage: "development", customer, discountCode: code.code },
        );
        logged.mockRestore();
        expect(result).toEqual({ ok: false, reason: "payment" });
        expect(couponDel).toHaveBeenCalledWith((await couponCreate.mock.results[0].value).id);
        expect((await holdsFor([saleItem.id, tee.id])).every((h) => h.status === "released")).toBe(true);
      });
    });

    it("refuses a guest's promo code before holding stock or calling Stripe", async () => {
      const v = await makeVariant({ stock: 4 });
      const code = await makeCode("promo");
      const { stripe, create } = fakeStripe();
      const result = await startCheckout([{ variantId: v.id, quantity: 1 }], {
        db, stripe, baseUrl, stage: "development", discountCode: code.code,
      });
      expect(result).toEqual({ ok: false, reason: "discount", message: DISCOUNT_SIGN_IN_MESSAGE });
      expect(create).not.toHaveBeenCalled();
      expect(await holdsFor([v.id])).toHaveLength(0);
    });

    it("refuses a code that became invalid since it was applied (used, expired, switched off)", async () => {
      const v = await makeVariant({ stock: 4 });
      const customer = await makeCustomer();
      const used = await makeCode("promo");
      await testDb.insert(orders).values({
        stripeCheckoutSessionId: `cs_test_start_${run}_${++counter}`,
        email: customer.email,
        customerId: customer.id,
        discountCodeId: used.id,
        subtotalCents: 2500,
        totalCents: 2500,
      });
      const expired = await makeCode("promo", { expiresAt: new Date(Date.now() - 1000) });
      const off = await makeCode("promo", { active: false });
      const { stripe, create } = fakeStripe();

      for (const code of [used, expired, off, { code: "NOSUCHCODE" }]) {
        const result = await startCheckout([{ variantId: v.id, quantity: 1 }], {
          db, stripe, baseUrl, stage: "development", customer, discountCode: code.code,
        });
        expect(result).toEqual({ ok: false, reason: "discount", message: DISCOUNT_INVALID_MESSAGE });
      }
      expect(create).not.toHaveBeenCalled();
      expect(await holdsFor([v.id])).toHaveLength(0);
    });

    describe("reserving the once-only use", () => {
      const start = (variantId: number, code: string, customer?: { id: number; email: string }) => {
        const { stripe } = fakeStripe();
        return startCheckout([{ variantId, quantity: 1 }], {
          db, stripe, baseUrl, stage: "development", customer, discountCode: code,
        });
      };
      const reservations = (codeId: number) =>
        testDb.select().from(stockHolds).where(eq(stockHolds.discountCodeId, codeId));

      it("lets only one of two simultaneous checkouts reserve a single-use code", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
        const a = await makeVariant({ stock: 5 });
        const b = await makeVariant({ stock: 5 });
        const code = await makeCode("store_credit", { percentOff: null, amountOffCents: 500, maxRedemptions: 1 });

        const results = await Promise.all([start(a.id, code.code), start(b.id, code.code)]);

        expect(results.filter((r) => r.ok)).toHaveLength(1);
        const loser = results.find((r) => !r.ok);
        expect(loser).toEqual({ ok: false, reason: "discount", message: DISCOUNT_INVALID_MESSAGE });
        expect(await reservations(code.id)).toHaveLength(1);
        // The refused checkout held no stock either.
        expect((await holdsFor([a.id, b.id])).length).toBe(1);
      });

      it("lets only one of many simultaneous checkouts by one account use a promo code", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
        const v = await makeVariant({ stock: 10 });
        const code = await makeCode("promo");
        const customer = await makeCustomer();

        const results = await Promise.all([1, 2, 3, 4].map(() => start(v.id, code.code, customer)));

        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(await reservations(code.id)).toHaveLength(1);
      });

      it("lets two different accounts reserve the same promo code", async () => {
        const v = await makeVariant({ stock: 5 });
        const code = await makeCode("promo");
        const [one, two] = [await makeCustomer(), await makeCustomer()];
        expect((await start(v.id, code.code, one)).ok).toBe(true);
        expect((await start(v.id, code.code, two)).ok).toBe(true);
      });

      it("reserves on one hold row of a multi-line cart", async () => {
        const a = await makeVariant({ stock: 5 });
        const b = await makeVariant({ stock: 5 });
        const code = await makeCode("thank_you", { maxRedemptions: 1 });
        const { stripe } = fakeStripe();
        const result = await startCheckout(
          [{ variantId: a.id, quantity: 1 }, { variantId: b.id, quantity: 1 }],
          { db, stripe, baseUrl, stage: "development", discountCode: code.code },
        );
        expect(result.ok).toBe(true);
        expect(await reservations(code.id)).toHaveLength(1);
        expect(await holdsFor([a.id, b.id])).toHaveLength(2);
      });

      it("gives the use back when the checkout is abandoned, its hold lapses or Stripe fails", async () => {
        const v = await makeVariant({ stock: 10 });
        const code = await makeCode("thank_you", { maxRedemptions: 1 });

        // Abandoned: released holds free the use.
        const first = await start(v.id, code.code);
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        expect((await start(v.id, code.code)).ok).toBe(false);
        await abandonCheckoutSession(first.sessionId, { db, stripe: fakeStripe().stripe });
        expect((await start(v.id, code.code)).ok).toBe(true);

        // Lapsed (the per-minute job has not swept it yet): the next start takes it over.
        await testDb
          .update(stockHolds)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(stockHolds.discountCodeId, code.id));
        expect((await start(v.id, code.code)).ok).toBe(true);

        // Stripe failing releases the hold and so the use.
        await testDb.update(stockHolds).set({ status: "released" }).where(eq(stockHolds.discountCodeId, code.id));
        const failed = await startCheckout([{ variantId: v.id, quantity: 1 }], {
          db, stripe: fakeStripe({ fail: true }).stripe, baseUrl, stage: "development", discountCode: code.code,
        });
        expect(failed).toEqual({ ok: false, reason: "payment" });
        expect((await start(v.id, code.code)).ok).toBe(true);
      });
    });
  });

  it("builds the Stripe line items from database prices and tax codes", async () => {
    const v = await makeVariant({ stock: 4, priceCents: 3333, taxCode: "txcd_20010001" });
    const { stripe, create } = fakeStripe();

    // The cart can only carry ids and quantities; extra fields (a forged price) are
    // ignored because nothing reads them.
    const cart = [{ variantId: v.id, quantity: 2, priceCents: 1 }];
    await startCheckout(cart, { db, stripe, baseUrl, stage: "development" });

    const params = create.mock.calls[0][0] as {
      line_items: { quantity: number; price_data: Record<string, unknown> }[];
      metadata: { holdIds: string };
    };
    expect(params.line_items).toHaveLength(1);
    expect(params.line_items[0].quantity).toBe(2);
    expect(params.line_items[0].price_data).toMatchObject({
      unit_amount: 3333,
      product_data: {
        tax_code: "txcd_20010001",
        metadata: { variantId: String(v.id) },
      },
    });
    const holds = await holdsFor([v.id]);
    expect(params.metadata.holdIds).toBe(holds.map((h) => h.id).join(","));
  });

  it("creates no holds and no Stripe session when stock is insufficient", async () => {
    const ok = await makeVariant({ stock: 5 });
    const scarce = await makeVariant({ stock: 1 });
    const soldOut = await makeVariant({ stock: 0 });
    const inactive = await makeVariant({ stock: 5, active: false });
    const { stripe, create } = fakeStripe();

    const result = await startCheckout(
      [
        { variantId: ok.id, quantity: 1 },
        { variantId: scarce.id, quantity: 2 },
        { variantId: soldOut.id, quantity: 1 },
        { variantId: inactive.id, quantity: 1 },
      ],
      { db, stripe, baseUrl, stage: "development" },
    );

    expect(result).toMatchObject({ ok: false, reason: "stock" });
    if (result.ok || result.reason !== "stock") return;
    expect(result.problems).toEqual(
      expect.arrayContaining([
        { variantId: scarce.id, kind: "short", available: 1 },
        { variantId: soldOut.id, kind: "sold_out", available: 0 },
        { variantId: inactive.id, kind: "unavailable", available: 0 },
      ]),
    );
    expect(result.problems.some((p) => p.variantId === ok.id)).toBe(false);
    expect(create).not.toHaveBeenCalled();
    expect(await holdsFor([ok.id, scarce.id, soldOut.id, inactive.id])).toHaveLength(0);
  });

  it("does not count expired holds, and does count active ones", async () => {
    const v = await makeVariant({ stock: 2 });
    await testDb.insert(stockHolds).values([
      { variantId: v.id, quantity: 2, expiresAt: new Date(Date.now() - 60_000) },
    ]);
    const first = await reserveStock([{ variantId: v.id, quantity: 2 }], db);
    expect(first.ok).toBe(true);
    const second = await reserveStock([{ variantId: v.id, quantity: 1 }], db);
    expect(second).toMatchObject({
      ok: false,
      problems: [{ kind: "sold_out", available: 0 }],
    });
  });

  describe("per-client cap on held units", () => {
    const clientHash = (name: string) => `${run}-${name}`.padEnd(64, "0");

    it("records the client key on each hold", async () => {
      const v = await makeVariant({ stock: 50 });
      const result = await reserveStock([{ variantId: v.id, quantity: 2 }], db, { keyHash: clientHash("a") });
      expect(result.ok).toBe(true);
      expect((await holdsFor([v.id]))[0].clientKeyHash).toBe(clientHash("a"));
    });

    it("refuses once the client's active holds plus the new cart exceed the cap, and holds nothing", async () => {
      const v = await makeVariant({ stock: 100 });
      const client = { keyHash: clientHash("cap") };
      const first = await reserveStock([{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT - 1 }], db, client);
      expect(first.ok).toBe(true);

      const second = await reserveStock([{ variantId: v.id, quantity: 2 }], db, client);
      expect(second).toEqual({ ok: false, problems: [], limited: true });
      expect(await holdsFor([v.id])).toHaveLength(1);

      // Exactly reaching the cap is fine.
      const third = await reserveStock([{ variantId: v.id, quantity: 1 }], db, client);
      expect(third.ok).toBe(true);
    });

    it("refuses a single cart over the cap", async () => {
      const v = await makeVariant({ stock: 100 });
      const result = await reserveStock([{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT + 1 }], db, {
        keyHash: clientHash("big"),
      });
      expect(result).toMatchObject({ ok: false, limited: true });
    });

    it("does not count other clients, released holds or expired holds", async () => {
      const v = await makeVariant({ stock: 200 });
      const mine = clientHash("mine");
      await testDb.insert(stockHolds).values([
        { variantId: v.id, quantity: 15, expiresAt: new Date(Date.now() + 60_000), clientKeyHash: clientHash("other") },
        { variantId: v.id, quantity: 15, expiresAt: new Date(Date.now() + 60_000), clientKeyHash: mine, status: "released" },
        { variantId: v.id, quantity: 15, expiresAt: new Date(Date.now() - 60_000), clientKeyHash: mine },
        // Holds from before the column existed have no client and never count against anyone.
        { variantId: v.id, quantity: 15, expiresAt: new Date(Date.now() + 60_000) },
      ]);
      const result = await reserveStock([{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT }], db, { keyHash: mine });
      expect(result.ok).toBe(true);
    });

    it("exempts admins from the cap but still records their key", async () => {
      const v = await makeVariant({ stock: 100 });
      const client = { keyHash: clientHash("admin"), exempt: true };
      const result = await reserveStock([{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT + 5 }], db, client);
      expect(result.ok).toBe(true);
    });

    it("applies no cap when no client is given", async () => {
      const v = await makeVariant({ stock: 100 });
      const result = await reserveStock([{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT + 5 }], db);
      expect(result.ok).toBe(true);
    });

    it("lets a released checkout's units be held again", async () => {
      const v = await makeVariant({ stock: 100 });
      const { stripe } = fakeStripe();
      const client = { keyHash: clientHash("again") };
      const deps = { db, stripe, baseUrl, stage: "development" as const, client };
      const cart = [{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT }];
      const started = await startCheckout(cart, deps);
      if (!started.ok) throw new Error("expected checkout to start");
      expect(await startCheckout(cart, deps)).toEqual({ ok: false, reason: "limit" });

      await abandonCheckoutSession(started.sessionId, { db, stripe });
      expect((await startCheckout(cart, deps)).ok).toBe(true);
    });

    it("lets only one of many simultaneous starts from one client through", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const v = await makeVariant({ stock: 200 });
      const client = { keyHash: clientHash("race") };
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          reserveStock([{ variantId: v.id, quantity: MAX_HELD_UNITS_PER_CLIENT }], db, client),
        ),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const held = (await holdsFor([v.id])).reduce((total, h) => total + h.quantity, 0);
      expect(held).toBe(MAX_HELD_UNITS_PER_CLIENT);
    });
  });

  it("releases the holds when Stripe fails", async () => {
    const v = await makeVariant({ stock: 3 });
    const { stripe, create } = fakeStripe({ fail: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await startCheckout([{ variantId: v.id, quantity: 2 }], {
      db,
      stripe,
      baseUrl,
      stage: "development",
    });
    spy.mockRestore();

    expect(result).toEqual({ ok: false, reason: "payment" });
    expect(create).toHaveBeenCalledTimes(1);
    const holds = await holdsFor([v.id]);
    expect(holds).toHaveLength(1);
    expect(holds[0].status).toBe("released");

    // The stock is available again.
    const retry = await reserveStock([{ variantId: v.id, quantity: 3 }], db);
    expect(retry.ok).toBe(true);
  });

  it("releases the holds when Stripe returns no URL", async () => {
    const v = await makeVariant({ stock: 3 });
    const { stripe, expire } = fakeStripe({ noUrl: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await startCheckout([{ variantId: v.id, quantity: 1 }], {
      db,
      stripe,
      baseUrl,
      stage: "development",
    });
    spy.mockRestore();

    expect(result).toEqual({ ok: false, reason: "payment" });
    expect(expire).toHaveBeenCalledTimes(1);
    expect((await holdsFor([v.id]))[0].status).toBe("released");
  });

  it("lets exactly one of two simultaneous checkouts take the last unit", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const v = await makeVariant({ stock: 1 });
    const { stripe } = fakeStripe();

    const results = await Promise.all([
      startCheckout([{ variantId: v.id, quantity: 1 }], { db, stripe, baseUrl, stage: "development" }),
      startCheckout([{ variantId: v.id, quantity: 1 }], { db, stripe, baseUrl, stage: "development" }),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "stock")).toHaveLength(1);
    const holds = await holdsFor([v.id]);
    expect(holds).toHaveLength(1);
    expect(holds[0].status).toBe("active");
  });

  it("never holds more than is on hand under heavy contention", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const v = await makeVariant({ stock: 3 });
    const { stripe } = fakeStripe();

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        startCheckout([{ variantId: v.id, quantity: 1 }], { db, stripe, baseUrl, stage: "development" }),
      ),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(3);
    const held = (await holdsFor([v.id]))
      .filter((h) => h.status === "active")
      .reduce((sum, h) => sum + h.quantity, 0);
    expect(held).toBe(3);
  });

  it("does not deadlock when carts list the same variants in opposite orders", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const a = await makeVariant({ stock: 6 });
    const b = await makeVariant({ stock: 6 });
    const { stripe } = fakeStripe();

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        startCheckout(
          i % 2 === 0
            ? [
                { variantId: a.id, quantity: 1 },
                { variantId: b.id, quantity: 1 },
              ]
            : [
                { variantId: b.id, quantity: 1 },
                { variantId: a.id, quantity: 1 },
              ],
          { db, stripe, baseUrl, stage: "development" },
        ),
      ),
    );

    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("abandoning an open session expires it and releases its holds", async () => {
    const v = await makeVariant({ stock: 2 });
    const { stripe, expire } = fakeStripe({ status: "open" });
    const started = await startCheckout([{ variantId: v.id, quantity: 2 }], {
      db,
      stripe,
      baseUrl,
      stage: "development",
    });
    if (!started.ok) throw new Error("expected checkout to start");

    const outcome = await abandonCheckoutSession(started.sessionId, { db, stripe });

    expect(outcome).toBe("released");
    expect(expire).toHaveBeenCalledWith(started.sessionId);
    expect((await holdsFor([v.id]))[0].status).toBe("released");
  });

  it("leaves a completed session's holds alone", async () => {
    const v = await makeVariant({ stock: 2 });
    const { stripe, expire } = fakeStripe({ status: "complete" });
    const started = await startCheckout([{ variantId: v.id, quantity: 1 }], {
      db,
      stripe,
      baseUrl,
      stage: "development",
    });
    if (!started.ok) throw new Error("expected checkout to start");

    const outcome = await abandonCheckoutSession(started.sessionId, { db, stripe });

    expect(outcome).toBe("complete");
    expect(expire).not.toHaveBeenCalled();
    expect((await holdsFor([v.id]))[0].status).toBe("active");
  });
});

describe("startCheckout (no database)", () => {
  it("rejects an empty cart", async () => {
    const result = await startCheckout([], {
      db: undefined as unknown as Db,
      stripe: undefined as unknown as CheckoutStripe,
      baseUrl: "https://shop.example.com",
      stage: "development",
    });
    expect(result).toEqual({ ok: false, reason: "empty" });
  });
});
