import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, products, tag, variants } from "@/lib/catalog/test-db";
import { creditLeftovers, discountCodes, orders, type Db } from "@/lib/db";
import type { OneTimeStripe } from "@/lib/discounts/one-time";
import { processCheckoutSession } from "./process";
import { fakeCheckoutSession, fakeOrdersStripe } from "./test-utils";

// Every fake order has $3.00 off (see fakeCheckoutSession), so a $10.00 store credit code leaves $7.00.
describe.skipIf(!databaseUrl)("leftover store credit (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-leftover-${run}`;
  const sessionPrefix = `cs_test_left_${run}_`;
  const stage = "development" as const;
  let counter = 0;
  const codeIds: number[] = [];

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    if (codeIds.length > 0) await testDb.delete(discountCodes).where(inArray(discountCodes.id, codeIds));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  async function makeVariant() {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Leftover test ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `LEFT-${run}-${n}`, size: "M", color: "Black", priceCents: 2500, stock: 10 })
      .returning();
    return variant;
  }

  async function makeUsedCode(kind: "store_credit" | "promo", amountOffCents: number) {
    const n = ++counter;
    const [row] = await testDb
      .insert(discountCodes)
      .values({
        code: `LEFT${run.toUpperCase()}${n}`,
        stripePromotionCodeId: `promo_left_${run}_${n}`,
        stripeCouponId: `coupon_left_${run}_${n}`,
        amountOffCents,
        kind,
        maxRedemptions: 1,
      })
      .returning();
    codeIds.push(row.id);
    return row;
  }

  function fakeCreditStripe(options: { failCoupons?: () => boolean } = {}) {
    return {
      coupons: {
        create: vi.fn(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          if (options.failCoupons?.()) throw new Error("Stripe is down");
          return { id: `coupon_new_${run}_${++counter}` };
        }),
        del: vi.fn(async (id: string) => ({ id, deleted: true })),
      },
      promotionCodes: {
        create: vi.fn(async () => ({ id: `promo_new_${run}_${++counter}` })),
        update: vi.fn(async () => ({})),
        list: vi.fn(async () => ({ data: [] })),
      },
    } as unknown as OneTimeStripe;
  }

  /** A paid session that used `code`. */
  async function setup(code: { stripePromotionCodeId: string | null }) {
    const variant = await makeVariant();
    const sessionId = `${sessionPrefix}${++counter}`;
    const fake = fakeCheckoutSession({ id: sessionId, lines: [{ variantId: variant.id, quantity: 1 }] });
    const session = { ...fake.session, discounts: [{ promotion_code: code.stripePromotionCodeId }] };
    const stripe = fakeOrdersStripe([{ ...fake, session }]);
    return { sessionId, stripe };
  }

  // Leftover codes only. The order may also get a thank-you code when another test file has
  // switched thank-you codes on in the shared database; it is cleaned up but not counted.
  async function newCodesFor(orderId: number) {
    const rows = await testDb.select().from(discountCodes).where(eq(discountCodes.sourceOrderId, orderId));
    codeIds.push(...rows.map((r) => r.id));
    return rows.filter((r) => r.kind !== "thank_you");
  }

  async function run1(sessionId: string, deps: Parameters<typeof processCheckoutSession>[1]) {
    const result = await processCheckoutSession(sessionId, deps);
    if (!("orderId" in result)) throw new Error("Expected an order");
    return result.orderId;
  }

  it("issues a new code for what the order did not use, and emails it", async () => {
    const used = await makeUsedCode("store_credit", 1000);
    const { sessionId, stripe } = await setup(used);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const creditStripe = fakeCreditStripe();

    const orderId = await run1(sessionId, { db, stripe: stripe.stripe, sendEmail, stage, creditStripe });

    const codes = await newCodesFor(orderId);
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({ kind: "store_credit", amountOffCents: 700, maxRedemptions: 1, expiresAt: null, active: true });
    const [leftover] = await testDb.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, orderId));
    expect(leftover).toMatchObject({ discountCodeId: codes[0].id });
    expect(leftover.emailedAt).not.toBeNull();

    const subjects = sendEmail.mock.calls.map((c) => (c[0] as { subject: string }).subject);
    expect(subjects).toHaveLength(2); // the order confirmation and the store credit
    const credit = sendEmail.mock.calls.map((c) => c[0] as { subject: string; text: string }).find((m) => /store credit/.test(m.subject))!;
    expect(credit.text).toContain(codes[0].code);
    expect(credit.text).toContain("$7.00");
  });

  it("issues nothing when the order used all of the code, or the code is not store credit", async () => {
    const exact = await makeUsedCode("store_credit", 300);
    const first = await setup(exact);
    const promo = await makeUsedCode("promo", 5000);
    const second = await setup(promo);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const creditStripe = fakeCreditStripe();

    const a = await run1(first.sessionId, { db, stripe: first.stripe.stripe, sendEmail, stage, creditStripe });
    const b = await run1(second.sessionId, { db, stripe: second.stripe.stripe, sendEmail, stage, creditStripe });

    expect(await newCodesFor(a)).toHaveLength(0);
    expect(await newCodesFor(b)).toHaveLength(0);
    expect(creditStripe.coupons.create).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(2); // only the two order confirmations
  });

  it("issues one code, and sends one email, however many times the webhook arrives", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
    const used = await makeUsedCode("store_credit", 1000);
    const { sessionId, stripe } = await setup(used);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const creditStripe = fakeCreditStripe();
    const deps = { db, stripe: stripe.stripe, sendEmail, stage, creditStripe };

    await Promise.all([processCheckoutSession(sessionId, deps), processCheckoutSession(sessionId, deps), processCheckoutSession(sessionId, deps)]);
    const [order] = await testDb.select().from(orders).where(eq(orders.stripeCheckoutSessionId, sessionId));
    await processCheckoutSession(sessionId, deps);

    expect(await newCodesFor(order.id)).toHaveLength(1);
    expect(creditStripe.coupons.create).toHaveBeenCalledTimes(1);
    const creditEmails = sendEmail.mock.calls.filter((c) => /store credit/.test((c[0] as { subject: string }).subject));
    expect(creditEmails).toHaveLength(1);
  });

  it("never blocks the order when Stripe fails, flags it, and a repeat webhook finishes the job", async () => {
    const used = await makeUsedCode("store_credit", 1000);
    const { sessionId, stripe } = await setup(used);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    let failing = true;
    const creditStripe = fakeCreditStripe({ failCoupons: () => failing });
    const deps = { db, stripe: stripe.stripe, sendEmail, stage, creditStripe };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const orderId = await run1(sessionId, deps);

    expect(logged).toHaveBeenCalledWith(expect.stringContaining("Could not issue the leftover store credit"), expect.any(Error));
    const [order] = await testDb.select().from(orders).where(eq(orders.id, orderId));
    expect(order).toMatchObject({ paymentStatus: "paid", needsAttention: true });
    expect(order.confirmationEmailSentAt).not.toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1); // the confirmation
    expect(await newCodesFor(orderId)).toHaveLength(0);
    expect(await testDb.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, orderId))).toHaveLength(0);

    failing = false;
    await processCheckoutSession(sessionId, deps);
    expect(await newCodesFor(orderId)).toHaveLength(1);
    logged.mockRestore();
  });

  it("emails the code on a repeat if the first email failed, without making a second code", async () => {
    const used = await makeUsedCode("store_credit", 1000);
    const { sessionId, stripe } = await setup(used);
    let failCredit = true;
    const sendEmail = vi.fn(async (message: { subject: string }) => {
      if (failCredit && /store credit/.test(message.subject)) throw new Error("SES is down");
    });
    const creditStripe = fakeCreditStripe();
    const deps = { db, stripe: stripe.stripe, sendEmail, stage, creditStripe };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const orderId = await run1(sessionId, deps);
    expect(await newCodesFor(orderId)).toHaveLength(1);
    const [before] = await testDb.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, orderId));
    expect(before.emailedAt).toBeNull();

    failCredit = false;
    await processCheckoutSession(sessionId, deps);

    expect(await newCodesFor(orderId)).toHaveLength(1);
    const [after] = await testDb.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, orderId));
    expect(after.emailedAt).not.toBeNull();
    logged.mockRestore();
  });

  it("issues no leftover credit for a second order that reuses a single-use code, and flags it", async () => {
    const used = await makeUsedCode("store_credit", 1000);
    const first = await setup(used);
    const second = await setup(used);
    const sendEmail = vi.fn(async (message: unknown) => void message);
    const creditStripe = fakeCreditStripe();

    const a = await run1(first.sessionId, { db, stripe: first.stripe.stripe, sendEmail, stage, creditStripe });
    const b = await run1(second.sessionId, { db, stripe: second.stripe.stripe, sendEmail, stage, creditStripe });

    expect(await newCodesFor(a)).toHaveLength(1); // the first order is credited its $7.00 leftover as before
    expect(await newCodesFor(b)).toHaveLength(0);
    const [orderB] = await testDb.select().from(orders).where(eq(orders.id, b));
    expect(orderB).toMatchObject({ discountCodeId: null, discountCode: used.code, needsAttention: true });
    expect(orderB.attentionReason).toMatch(/already used on an earlier order/i);
    expect(await testDb.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, b))).toHaveLength(0);
    expect(creditStripe.coupons.create).toHaveBeenCalledTimes(1);
  });
});
