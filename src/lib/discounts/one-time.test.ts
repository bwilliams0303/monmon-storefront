import { readFileSync } from "node:fs";
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { updateThankYouOffer } from "@/lib/admin/discounts/one-time";
import { CONCURRENT_TEST_TIMEOUT_MS, createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { discountCodes, orders, thankYouOffer, type Db } from "@/lib/db";
import {
  activateDueCodes,
  createOneTimeCode,
  deactivateUnusedCodesForOrder,
  generateCode,
  getThankYouOffer,
  issueThankYouCode,
  type OneTimeStripe,
} from "./one-time";

/** Tags this run's fake Stripe ids and test rows so they never clash with other runs. */
const run = tag();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("the library stays usable from the cron Lambda", () => {
  it("imports nothing that needs Next.js", () => {
    const source = readFileSync(new URL("./one-time.ts", import.meta.url), "utf8");
    for (const forbidden of ["server-only", '"@/', '"../db"', "/env", "/stripe"]) {
      const importLines = source.split("\n").filter((line) => /^\s*(import|export) .* from /.test(line));
      expect(importLines.filter((line) => line.includes(forbidden) && !line.includes("import type")), forbidden).toEqual([]);
    }
  });
});

describe("generateCode", () => {
  it("is a readable prefix then 8 characters with no look-alikes, and fits the admin's code rules", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const code = generateCode("THANKS");
      expect(code).toMatch(/^THANKS[A-HJKMNP-Z2-9]{8}$/);
      expect(code.slice(6)).not.toMatch(/[01OIL]/);
      expect(code).toMatch(/^[A-Z0-9]{3,20}$/); // discountFormSchema's rule, and Stripe's letters/digits
      seen.add(code);
    }
    expect(seen.size).toBe(2000);
    expect(generateCode("CREDIT")).toMatch(/^CREDIT[A-Z2-9]{8}$/);
  });

  it("can make longer codes that still fit the admin's code rules", () => {
    for (let i = 0; i < 500; i++) {
      const code = generateCode("CREDIT", 12);
      expect(code).toMatch(/^CREDIT[A-HJKMNP-Z2-9]{12}$/);
      expect(code).toMatch(/^[A-Z0-9]{3,20}$/);
    }
  });
});

/** A fake Stripe that numbers what it creates and can be told to fail. */
let fakes = 0;
function fakeStripe() {
  const instance = ++fakes;
  let n = 0;
  const couponId = (i: number) => `coupon_${run}_${instance}_${i}`;
  const promoId = (i: number) => `promo_${run}_${instance}_${i}`;
  const state = {
    couponsCreated: [] as string[],
    couponsDeleted: [] as string[],
    failPromoCreate: 0,
    failUpdateFor: new Set<string>(),
    /** Whether each promotion code is currently on in this fake Stripe. */
    active: new Map<string, boolean>(),
  };
  const mocks = {
    coupons: {
      create: vi.fn(async (params: unknown) => {
        void params;
        await new Promise((resolve) => setTimeout(resolve, 5));
        const id = couponId(++n);
        state.couponsCreated.push(id);
        return { id };
      }),
      del: vi.fn(async (id: string) => {
        state.couponsDeleted.push(id);
        return { id, deleted: true };
      }),
    },
    promotionCodes: {
      create: vi.fn(async (params: { active?: boolean }, options: unknown) => {
        void options;
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (state.failPromoCreate > 0) {
          state.failPromoCreate--;
          throw new Error("stripe down");
        }
        const id = promoId(++n);
        state.active.set(id, params.active ?? true);
        return { id };
      }),
      update: vi.fn(async (id: string, params: { active?: boolean }) => {
        if (state.failUpdateFor.has(id)) throw new Error("stripe down");
        if (params.active !== undefined) state.active.set(id, params.active);
        return { id };
      }),
      list: vi.fn(),
    },
  };
  return { stripe: mocks as unknown as OneTimeStripe, mocks, state, couponId, promoId };
}

describe.skipIf(!databaseUrl)("one-time codes (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;

  const sessionPrefix = `cs_test_${run}_`;
  let counter = 0;

  async function makeOrder(
    overrides: Partial<typeof orders.$inferInsert> = {},
  ): Promise<number> {
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${++counter}`,
        email: "buyer@example.com",
        subtotalCents: 5000,
        totalCents: 5000,
        ...overrides,
      })
      .returning({ id: orders.id });
    return order.id;
  }

  const rowsForOrder = (orderId: number) =>
    testDb.select().from(discountCodes).where(eq(discountCodes.sourceOrderId, orderId));

  async function resetOffer(values: Partial<typeof thankYouOffer.$inferInsert> = {}) {
    await testDb
      .update(thankYouOffer)
      .set({ enabled: true, percentOff: 10, amountOffCents: null, validDays: 60, stripeCouponId: null, ...values })
      .where(eq(thankYouOffer.id, 1));
  }

  beforeEach(() => resetOffer());

  /** A thank-you code waiting to start, whose start time has now passed. */
  async function dueCode(orderOverrides: Partial<typeof orders.$inferInsert> = {}, stripeBox = fakeStripe()) {
    const orderId = await makeOrder(orderOverrides);
    await issueThankYouCode({ db, stripe: stripeBox.stripe }, { orderId, activatesAt: new Date(Date.now() + HOUR) });
    await testDb
      .update(discountCodes)
      .set({ activatesAt: new Date(Date.now() - 1000) })
      .where(eq(discountCodes.sourceOrderId, orderId));
    const [row] = await rowsForOrder(orderId);
    return { orderId, row };
  }

  afterAll(async () => {
    const mine = await testDb.select({ id: orders.id }).from(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    const ids = mine.map((o) => o.id);
    if (ids.length > 0) {
      await testDb.update(orders).set({ discountCodeId: null }).where(inArray(orders.id, ids));
      await testDb.delete(discountCodes).where(inArray(discountCodes.sourceOrderId, ids));
    }
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await resetOffer();
    await pool.end();
  });

  describe("issueThankYouCode", () => {
    it("creates a switched-off, single-use code for a future start and returns its details", async () => {
      const { stripe, mocks, couponId, promoId } = fakeStripe();
      const orderId = await makeOrder();
      const activatesAt = new Date(Date.now() + HOUR);

      const issued = await issueThankYouCode({ db, stripe }, { orderId, activatesAt });

      expect(issued).toMatchObject({ percentOff: 10, amountOffCents: null, activatesAt });
      expect(issued?.code).toMatch(/^THANKS[A-Z2-9]{8}$/);
      expect(issued?.expiresAt?.getTime()).toBe(activatesAt.getTime() + 60 * DAY);
      expect(mocks.coupons.create).toHaveBeenCalledTimes(1);
      expect(mocks.coupons.create).toHaveBeenCalledWith(
        expect.objectContaining({ percent_off: 10, duration: "once" }),
      );
      expect(mocks.promotionCodes.create).toHaveBeenCalledTimes(1);
      expect(mocks.promotionCodes.create).toHaveBeenCalledWith(
        {
          promotion: { type: "coupon", coupon: couponId(1) },
          code: issued?.code,
          active: false,
          max_redemptions: 1,
          expires_at: Math.floor((activatesAt.getTime() + 60 * DAY) / 1000),
        },
        expect.objectContaining({ idempotencyKey: expect.stringMatching(/^one-time-code-THANKS[A-Z2-9]{8}$/) }),
      );

      const [row] = await rowsForOrder(orderId);
      expect(row).toMatchObject({
        kind: "thank_you",
        active: false,
        stripePromotionCodeId: promoId(2),
        stripeCouponId: couponId(1),
        maxRedemptions: 1,
        deactivatedReason: null,
      });
      expect((await getThankYouOffer(db))?.stripeCouponId).toBe(couponId(1));
    });

    it("makes the code active straight away when it starts now, and reuses the offer's coupon", async () => {
      const { stripe, mocks } = fakeStripe();
      const first = await makeOrder();
      const second = await makeOrder();
      await issueThankYouCode({ db, stripe }, { orderId: first, activatesAt: new Date(Date.now() - 1000) });
      const issued = await issueThankYouCode({ db, stripe }, { orderId: second, activatesAt: new Date(Date.now() - 1000) });

      expect(mocks.coupons.create).toHaveBeenCalledTimes(1);
      expect(mocks.promotionCodes.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ active: true, code: issued?.code }),
        expect.anything(),
      );
      expect((await rowsForOrder(second))[0].active).toBe(true);
    });

    it("sends dollars off as USD cents", async () => {
      await resetOffer({ percentOff: null, amountOffCents: 500, validDays: 30 });
      const { stripe, mocks } = fakeStripe();
      const issued = await issueThankYouCode(
        { db, stripe },
        { orderId: await makeOrder(), activatesAt: new Date(Date.now() + HOUR) },
      );
      expect(issued).toMatchObject({ percentOff: null, amountOffCents: 500 });
      expect(mocks.coupons.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount_off: 500, currency: "usd" }),
      );
    });

    it("returns null, and touches nothing, when the offer is turned off", async () => {
      await resetOffer({ enabled: false });
      const { stripe, mocks } = fakeStripe();
      const orderId = await makeOrder();
      expect(await issueThankYouCode({ db, stripe }, { orderId, activatesAt: new Date() })).toBeNull();
      expect(mocks.coupons.create).not.toHaveBeenCalled();
      expect(mocks.promotionCodes.create).not.toHaveBeenCalled();
      expect(await rowsForOrder(orderId)).toHaveLength(0);
    });

    it("gives the same code again, with no more Stripe calls, when called twice", async () => {
      const { stripe, mocks } = fakeStripe();
      const orderId = await makeOrder();
      const activatesAt = new Date(Date.now() + HOUR);
      const a = await issueThankYouCode({ db, stripe }, { orderId, activatesAt });
      const b = await issueThankYouCode({ db, stripe }, { orderId, activatesAt: new Date(activatesAt.getTime() + 5000) });
      expect(b).toEqual(a);
      expect(mocks.promotionCodes.create).toHaveBeenCalledTimes(1);
      expect(await rowsForOrder(orderId)).toHaveLength(1);
    });

    it("makes exactly one row and one Stripe promotion code when called at the same time", { timeout: CONCURRENT_TEST_TIMEOUT_MS }, async () => {
      const { stripe, mocks, state } = fakeStripe();
      const orderId = await makeOrder();
      const activatesAt = new Date(Date.now() + HOUR);

      const results = await Promise.all(
        Array.from({ length: 6 }, () => issueThankYouCode({ db, stripe }, { orderId, activatesAt })),
      );

      expect(await rowsForOrder(orderId)).toHaveLength(1);
      expect(mocks.promotionCodes.create).toHaveBeenCalledTimes(1);
      expect(new Set(results.map((r) => r?.code)).size).toBe(1);
      // Racing calls may each make a coupon, but only one is kept and the rest are removed.
      const kept = state.couponsCreated.filter((id) => !state.couponsDeleted.includes(id));
      expect(kept).toEqual([(await getThankYouOffer(db))?.stripeCouponId]);
      expect((await rowsForOrder(orderId))[0].stripeCouponId).toBe(kept[0]);
    });

    it("finishes a half-done row on retry: same row, same code, same idempotency key", async () => {
      const { stripe, mocks, state } = fakeStripe();
      const orderId = await makeOrder();
      const activatesAt = new Date(Date.now() + HOUR);
      state.failPromoCreate = 1;

      await expect(issueThankYouCode({ db, stripe }, { orderId, activatesAt })).rejects.toThrow("stripe down");
      const [half] = await rowsForOrder(orderId);
      expect(half.stripePromotionCodeId).toBeNull();

      const issued = await issueThankYouCode({ db, stripe }, { orderId, activatesAt });

      const rows = await rowsForOrder(orderId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: half.id, code: half.code });
      expect(rows[0].stripePromotionCodeId).not.toBeNull();
      expect(issued?.code).toBe(half.code);
      const keys = mocks.promotionCodes.create.mock.calls.map((call) => (call[1] as { idempotencyKey: string }).idempotencyKey);
      expect(keys).toEqual([`one-time-code-${half.code}`, `one-time-code-${half.code}`]);
    });

    it("keys Stripe on the code text, so the same row id in another database gets a different key", async () => {
      const { stripe, mocks } = fakeStripe();
      const orderId = await makeOrder();
      const activatesAt = new Date(Date.now() + HOUR);
      const keyOf = (call: number) => (mocks.promotionCodes.create.mock.calls[call][1] as { idempotencyKey: string }).idempotencyKey;

      const first = await issueThankYouCode({ db, stripe }, { orderId, activatesAt });
      const [row] = await rowsForOrder(orderId);
      expect(keyOf(0)).toBe(`one-time-code-${first?.code}`);
      expect(keyOf(0)).not.toContain(`-${row.id}`);

      // Simulate another database's row 'row.id': same id, different code, not finished yet.
      const otherCode = generateCode("THANKS");
      await testDb
        .update(discountCodes)
        .set({ code: otherCode, stripePromotionCodeId: null, active: false })
        .where(eq(discountCodes.id, row.id));
      await issueThankYouCode({ db, stripe }, { orderId, activatesAt });

      expect(keyOf(1)).toBe(`one-time-code-${otherCode}`);
      expect(keyOf(1)).not.toBe(keyOf(0));
    });

    it("uses a new coupon after the offer's amount changes, and leaves earlier codes alone", async () => {
      const { stripe, mocks, couponId } = fakeStripe();
      const before = await makeOrder();
      const after = await makeOrder();
      const activatesAt = new Date(Date.now() + HOUR);
      await issueThankYouCode({ db, stripe }, { orderId: before, activatesAt });

      expect((await updateThankYouOffer(db, { enabled: true, percentOff: 15, amountOffCents: null, validDays: 60 })).status).toBe("success");
      expect((await getThankYouOffer(db))?.stripeCouponId).toBeNull();
      await issueThankYouCode({ db, stripe }, { orderId: after, activatesAt });

      expect(mocks.coupons.create).toHaveBeenCalledTimes(2);
      expect(mocks.coupons.create).toHaveBeenLastCalledWith(expect.objectContaining({ percent_off: 15 }));
      expect((await rowsForOrder(before))[0]).toMatchObject({ percentOff: 10, stripeCouponId: couponId(1) });
      expect((await rowsForOrder(after))[0]).toMatchObject({ percentOff: 15 });
    });

    it("keeps the coupon when only the number of days changes", async () => {
      const { stripe, couponId } = fakeStripe();
      await issueThankYouCode({ db, stripe }, { orderId: await makeOrder(), activatesAt: new Date(Date.now() + HOUR) });
      await updateThankYouOffer(db, { enabled: true, percentOff: 10, amountOffCents: null, validDays: 90 });
      expect((await getThankYouOffer(db))).toMatchObject({ stripeCouponId: couponId(1), validDays: 90 });
    });
  });

  describe("createOneTimeCode", () => {
    it("makes a single-use store credit code that is active now and never expires", async () => {
      const { stripe, mocks, couponId } = fakeStripe();
      const orderId = await makeOrder();
      const issued = await createOneTimeCode({ db, stripe }, { amountOffCents: 2500, sourceOrderId: orderId });

      expect(issued).toMatchObject({ amountOffCents: 2500, percentOff: null, expiresAt: null, activatesAt: null });
      // Store credit is worth real money, so its codes are longer (12 characters) than thank-you codes (8).
      expect(issued.code).toMatch(/^CREDIT[A-HJKMNP-Z2-9]{12}$/);
      expect(mocks.coupons.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount_off: 2500, currency: "usd", duration: "once" }),
      );
      expect(mocks.promotionCodes.create).toHaveBeenCalledWith(
        { promotion: { type: "coupon", coupon: couponId(1) }, code: issued.code, active: true, max_redemptions: 1 },
        expect.anything(),
      );
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ kind: "store_credit", active: true });
    });

    it("keeps nothing when Stripe fails", async () => {
      const { stripe, state, couponId } = fakeStripe();
      state.failPromoCreate = 1;
      const orderId = await makeOrder();
      await expect(createOneTimeCode({ db, stripe }, { amountOffCents: 1000, sourceOrderId: orderId })).rejects.toThrow();
      expect(await rowsForOrder(orderId)).toHaveLength(0);
      expect(state.couponsDeleted).toEqual([couponId(1)]);
    });

    it("rejects a zero or fractional amount", async () => {
      const { stripe } = fakeStripe();
      await expect(createOneTimeCode({ db, stripe }, { amountOffCents: 0 })).rejects.toThrow();
      await expect(createOneTimeCode({ db, stripe }, { amountOffCents: 12.5 })).rejects.toThrow();
    });
  });

  describe("activateDueCodes", () => {
    it("switches on only codes that are due and whose order is still paid and not canceled", async () => {
      const stripeBox = fakeStripe();
      const ok = await dueCode({}, stripeBox);
      const canceled = await dueCode({ fulfillmentStatus: "canceled" }, stripeBox);
      const refunded = await dueCode({ paymentStatus: "refunded" }, stripeBox);
      const partial = await dueCode({ paymentStatus: "partially_refunded" }, stripeBox);
      const future = await makeOrder();
      await issueThankYouCode({ db, stripe: stripeBox.stripe }, { orderId: future, activatesAt: new Date(Date.now() + HOUR) });
      stripeBox.mocks.promotionCodes.update.mockClear();

      const result = await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());

      // Other test runs' leftovers are possible in a shared database, so count at least ours.
      expect(result.activated).toBeGreaterThanOrEqual(1);
      expect(result.leftOff).toBeGreaterThanOrEqual(3);
      const [okRow] = await rowsForOrder(ok.orderId);
      expect(okRow).toMatchObject({ active: true, deactivatedReason: null });
      expect(stripeBox.mocks.promotionCodes.update).toHaveBeenCalledWith(ok.row.stripePromotionCodeId, { active: true });

      for (const [bad, reason] of [
        [canceled, "Order canceled"],
        [refunded, "Order refunded"],
        [partial, "Order refunded"],
      ] as const) {
        const [row] = await rowsForOrder(bad.orderId);
        expect(row).toMatchObject({ active: false, deactivatedReason: reason });
        expect(stripeBox.mocks.promotionCodes.update).not.toHaveBeenCalledWith(bad.row.stripePromotionCodeId, expect.anything());
      }
      const [futureRow] = await rowsForOrder(future);
      expect(futureRow).toMatchObject({ active: false, deactivatedReason: null });

      // A second run has nothing left to do for these.
      stripeBox.mocks.promotionCodes.update.mockClear();
      await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());
      expect(stripeBox.mocks.promotionCodes.update).not.toHaveBeenCalledWith(ok.row.stripePromotionCodeId, expect.anything());
    });

    it("keeps going when Stripe fails for one code, and retries it next time", async () => {
      const stripeBox = fakeStripe();
      const bad = await dueCode({}, stripeBox);
      const good = await dueCode({}, stripeBox);
      stripeBox.state.failUpdateFor.add(bad.row.stripePromotionCodeId as string);
      vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());

      expect(result.failed).toBeGreaterThanOrEqual(1);
      expect((await rowsForOrder(good.orderId))[0].active).toBe(true);
      expect((await rowsForOrder(bad.orderId))[0]).toMatchObject({ active: false, deactivatedReason: null });

      stripeBox.state.failUpdateFor.clear();
      await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());
      expect((await rowsForOrder(bad.orderId))[0].active).toBe(true);
    });

    it("puts Stripe back off if the code was turned off while it was being switched on", async () => {
      const stripeBox = fakeStripe();
      const { orderId, row } = await dueCode({}, stripeBox);
      // The admin turns it off between our check and our save.
      stripeBox.mocks.promotionCodes.update.mockImplementationOnce(async (id: string) => {
        await testDb
          .update(discountCodes)
          .set({ deactivatedReason: "Turned off by an admin" })
          .where(eq(discountCodes.id, row.id));
        return { id } as never;
      });

      await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());

      const calls = stripeBox.mocks.promotionCodes.update.mock.calls.filter((call) => call[0] === row.stripePromotionCodeId);
      expect(calls.map((call) => call[1])).toEqual([{ active: true }, { active: false }]);
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ active: false, deactivatedReason: "Turned off by an admin" });
    });
  });

  describe("deactivateUnusedCodesForOrder", () => {
    it("turns off an unused code in Stripe and the database, with the reason", async () => {
      const stripeBox = fakeStripe();
      const orderId = await makeOrder();
      await issueThankYouCode({ db, stripe: stripeBox.stripe }, { orderId, activatesAt: new Date(Date.now() - 1000) });
      const [before] = await rowsForOrder(orderId);
      expect(before.active).toBe(true);

      const result = await deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled");

      expect(result).toEqual({ deactivated: 1, failed: 0 });
      expect(stripeBox.mocks.promotionCodes.update).toHaveBeenLastCalledWith(before.stripePromotionCodeId, { active: false });
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ active: false, deactivatedReason: "Order canceled" });
    });

    it("also covers a code that is still waiting to start, so it never switches on", async () => {
      const stripeBox = fakeStripe();
      const orderId = await makeOrder();
      await issueThankYouCode({ db, stripe: stripeBox.stripe }, { orderId, activatesAt: new Date(Date.now() + HOUR) });
      await deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled");
      await testDb.update(discountCodes).set({ activatesAt: new Date(Date.now() - 1000) }).where(eq(discountCodes.sourceOrderId, orderId));
      stripeBox.mocks.promotionCodes.update.mockClear();

      await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());

      expect(stripeBox.mocks.promotionCodes.update).not.toHaveBeenCalled();
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ active: false, deactivatedReason: "Order canceled" });
    });

    it("skips a code that has been used", async () => {
      const stripeBox = fakeStripe();
      const orderId = await makeOrder();
      await issueThankYouCode({ db, stripe: stripeBox.stripe }, { orderId, activatesAt: new Date(Date.now() - 1000) });
      const [code] = await rowsForOrder(orderId);
      await makeOrder({ discountCodeId: code.id, discountCode: code.code });
      stripeBox.mocks.promotionCodes.update.mockClear();

      const result = await deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled");

      expect(result).toEqual({ deactivated: 0, failed: 0 });
      expect(stripeBox.mocks.promotionCodes.update).not.toHaveBeenCalled();
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ active: true, deactivatedReason: null });
    });

    it("keeps the reason in the database and counts a failure when Stripe fails, then a retry finishes the Stripe part", async () => {
      const stripeBox = fakeStripe();
      const orderId = await makeOrder();
      await issueThankYouCode({ db, stripe: stripeBox.stripe }, { orderId, activatesAt: new Date(Date.now() - 1000) });
      const [code] = await rowsForOrder(orderId);
      const promoId = code.stripePromotionCodeId as string;
      stripeBox.state.failUpdateFor.add(promoId);
      vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled");

      expect(result).toEqual({ deactivated: 0, failed: 1 });
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ active: false, deactivatedReason: "Order canceled" });
      expect(stripeBox.state.active.get(promoId)).toBe(true); // still on at Stripe, and the caller knows

      stripeBox.state.failUpdateFor.clear();
      expect(await deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled")).toEqual({
        deactivated: 1,
        failed: 0,
      });
      expect(stripeBox.state.active.get(promoId)).toBe(false);
    });

    it("never leaves Stripe on when a cancel lands between activation's read and its Stripe call", async () => {
      const stripeBox = fakeStripe();
      const { orderId, row } = await dueCode({}, stripeBox);
      const promoId = row.stripePromotionCodeId as string;
      expect(stripeBox.state.active.get(promoId)).toBe(false);

      // activateDueCodes has read the row and is about to call Stripe; the cancel runs completely first.
      stripeBox.mocks.promotionCodes.update.mockImplementationOnce(async (id: string, params: { active?: boolean }) => {
        expect(await deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled")).toEqual({
          deactivated: 1,
          failed: 0,
        });
        stripeBox.state.active.set(id, params.active ?? true);
        return { id } as never;
      });

      const result = await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());

      expect(result.activated).toBe(0);
      expect(stripeBox.state.active.get(promoId)).toBe(false);
      expect((await rowsForOrder(orderId))[0]).toMatchObject({ active: false, deactivatedReason: "Order canceled" });
    });

    it("never leaves Stripe on when the cancel's database step lands during activation's Stripe call", async () => {
      const stripeBox = fakeStripe();
      const { orderId, row } = await dueCode({}, stripeBox);
      const promoId = row.stripePromotionCodeId as string;
      let cancel: Promise<unknown> | undefined;

      // The cancel starts (database first) while Stripe is being switched on, and finishes after.
      stripeBox.mocks.promotionCodes.update.mockImplementationOnce(async (id: string, params: { active?: boolean }) => {
        await testDb
          .update(discountCodes)
          .set({ active: false, deactivatedReason: "Order canceled" })
          .where(eq(discountCodes.id, row.id));
        stripeBox.state.active.set(id, params.active ?? true);
        cancel = deactivateUnusedCodesForOrder({ db, stripe: stripeBox.stripe }, orderId, "Order canceled");
        return { id } as never;
      });

      await activateDueCodes({ db, stripe: stripeBox.stripe }, new Date());
      await cancel;

      expect(stripeBox.state.active.get(promoId)).toBe(false);
    });
  });
});
