import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { discountCodes, orders, type Db } from "@/lib/db";
import { createOneTimeCode } from "@/lib/discounts/one-time";
import { listOneTimeCodes, parseOrderNumber, turnOffOneTimeCode } from "./one-time";
import { offerFormSchema, oneTimeListQuerySchema } from "./parse";
import { reactivateDiscount, timesUsed, type DiscountStripe } from "./service";
import { canTurnOff, oneTimeState } from "./status";

const HOUR = 60 * 60 * 1000;
const run = tag();
let ids = 0;

function fakeStripe(options: { updateError?: unknown } = {}) {
  const mocks = {
    coupons: {
      create: vi.fn(async () => ({ id: `coupon_${run}_${++ids}` })),
      del: vi.fn(async (id: string) => ({ id, deleted: true })),
    },
    promotionCodes: {
      create: vi.fn(async () => ({ id: `promo_${run}_${++ids}` })),
      update: vi.fn(async (id: string) => {
        if (options.updateError) throw options.updateError;
        return { id };
      }),
      list: vi.fn(),
    },
  };
  return { stripe: mocks as unknown as DiscountStripe, mocks };
}

describe("oneTimeState", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  const base = {
    active: true,
    activatesAt: null,
    expiresAt: new Date("2026-08-01T00:00:00Z"),
    deactivatedReason: null,
    stripePromotionCodeId: "promo_1",
  };

  it("describes each state in the order an admin cares about", () => {
    expect(oneTimeState(base, null, now)).toEqual({ kind: "active" });
    expect(oneTimeState({ ...base, active: false, activatesAt: new Date("2026-06-01T13:00:00Z") }, null, now)).toEqual({ kind: "waiting" });
    expect(oneTimeState(base, 12, now)).toEqual({ kind: "used", orderId: 12 });
    expect(oneTimeState({ ...base, expiresAt: new Date("2026-05-01T00:00:00Z") }, null, now)).toEqual({ kind: "expired" });
    expect(oneTimeState({ ...base, active: false, deactivatedReason: "Order canceled" }, null, now)).toEqual({ kind: "off", reason: "Order canceled" });
    expect(oneTimeState({ ...base, stripePromotionCodeId: null }, null, now)).toEqual({ kind: "setting-up" });
  });

  it("offers Turn off only while the code could still be used", () => {
    expect(canTurnOff({ kind: "active" })).toBe(true);
    expect(canTurnOff({ kind: "waiting" })).toBe(true);
    for (const state of [{ kind: "used", orderId: 1 }, { kind: "expired" }, { kind: "off", reason: null }] as const) {
      expect(canTurnOff(state)).toBe(false);
    }
  });
});

describe("the thank-you offer form", () => {
  const good = { enabled: "on", kind: "percent", value: "10", validDays: "60" };

  it("reads percent or dollars, the on/off box and the days", () => {
    expect(offerFormSchema.parse(good)).toEqual({ enabled: true, percentOff: 10, amountOffCents: null, validDays: 60 });
    expect(offerFormSchema.parse({ ...good, enabled: undefined, kind: "amount", value: "5" })).toEqual({
      enabled: false,
      percentOff: null,
      amountOffCents: 500,
      validDays: 60,
    });
  });

  it.each([
    [{ validDays: "6" }, "validDays"],
    [{ validDays: "366" }, "validDays"],
    [{ validDays: "ten" }, "validDays"],
    [{ value: "0" }, "value"],
    [{ value: "101" }, "value"],
    [{ kind: "amount", value: "-1" }, "value"],
    [{ kind: "bogus" }, "kind"],
  ])("rejects %j", (override, field) => {
    const result = offerFormSchema.safeParse({ ...good, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path[0]).toBe(field);
  });

  it("accepts the edges of the days range", () => {
    expect(offerFormSchema.parse({ ...good, validDays: "7" }).validDays).toBe(7);
    expect(offerFormSchema.parse({ ...good, validDays: "365" }).validDays).toBe(365);
  });
});

describe("one-time code search", () => {
  it("understands order numbers", () => {
    expect(parseOrderNumber("MM-123")).toBe(123);
    expect(parseOrderNumber(" mm123 ")).toBe(123);
    expect(parseOrderNumber("THANKS")).toBeNull();
    expect(parseOrderNumber("MM-")).toBeNull();
  });

  it("falls back to the defaults for odd addresses", () => {
    expect(oneTimeListQuerySchema.parse({ q: undefined, page: "abc" })).toEqual({ q: "", page: 1 });
    expect(oneTimeListQuerySchema.parse({ q: "  THANKS  ", page: "3" })).toEqual({ q: "THANKS", page: 3 });
    expect(oneTimeListQuerySchema.parse({ q: "x".repeat(200), page: "-2" })).toEqual({ q: "", page: 1 });
  });
});

describe.skipIf(!databaseUrl)("the discount manager (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const sessionPrefix = `cs_test_${run}_`;
  const promoPrefix = `MGR${run.toUpperCase()}`;
  let counter = 0;

  async function makeOrder(overrides: Partial<typeof orders.$inferInsert> = {}) {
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

  async function makePromo(overrides: Partial<typeof discountCodes.$inferInsert> = {}) {
    const [row] = await testDb
      .insert(discountCodes)
      .values({
        code: `${promoPrefix}${++counter}`,
        stripePromotionCodeId: `promo_${run}_p${counter}`,
        stripeCouponId: `coupon_${run}_p${counter}`,
        percentOff: 10,
        active: false,
        ...overrides,
      })
      .returning();
    return row;
  }

  afterAll(async () => {
    const mine = await testDb.select({ id: orders.id }).from(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    const orderIds = mine.map((o) => o.id);
    if (orderIds.length > 0) {
      await testDb.update(orders).set({ discountCodeId: null }).where(inArray(orders.id, orderIds));
      await testDb.delete(discountCodes).where(inArray(discountCodes.sourceOrderId, orderIds));
    }
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(discountCodes).where(like(discountCodes.code, `${promoPrefix}%`));
    await pool.end();
  });

  describe("reactivateDiscount", () => {
    it("switches a promo code back on in Stripe, then the row", async () => {
      const { stripe, mocks } = fakeStripe();
      const row = await makePromo({ expiresAt: new Date(Date.now() + 24 * HOUR), maxRedemptions: 5 });

      const result = await reactivateDiscount({ db, stripe }, row.id);

      expect(result.status).toBe("success");
      expect(mocks.promotionCodes.update).toHaveBeenCalledWith(row.stripePromotionCodeId, { active: true });
      expect((await testDb.select().from(discountCodes).where(eq(discountCodes.id, row.id)))[0].active).toBe(true);
    });

    it("refuses an expired code, without calling Stripe", async () => {
      const { stripe, mocks } = fakeStripe();
      const row = await makePromo({ expiresAt: new Date(Date.now() - HOUR) });
      const result = await reactivateDiscount({ db, stripe }, row.id);
      expect(result.status).toBe("error");
      expect(result.message).toMatch(/expired/);
      expect(mocks.promotionCodes.update).not.toHaveBeenCalled();
      expect((await testDb.select().from(discountCodes).where(eq(discountCodes.id, row.id)))[0].active).toBe(false);
    });

    it("refuses a code that has been used as many times as it allows", async () => {
      const { stripe, mocks } = fakeStripe();
      const row = await makePromo({ maxRedemptions: 1 });
      await makeOrder({ discountCodeId: row.id, discountCode: row.code });
      const result = await reactivateDiscount({ db, stripe }, row.id);
      expect(result.status).toBe("error");
      expect(result.message).toMatch(/most times/);
      expect(mocks.promotionCodes.update).not.toHaveBeenCalled();
    });

    it("leaves the row off when Stripe refuses", async () => {
      const { stripe } = fakeStripe({ updateError: { type: "StripeInvalidRequestError", message: "Not redeemable." } });
      const row = await makePromo();
      const result = await reactivateDiscount({ db, stripe }, row.id);
      expect(result.status).toBe("error");
      expect(result.message).toContain("Not redeemable.");
      expect(result.message).toMatch(/still off/);
      expect((await testDb.select().from(discountCodes).where(eq(discountCodes.id, row.id)))[0].active).toBe(false);
    });

    it("says it could not turn the code on (not create it) when Stripe fails in an unknown way", async () => {
      const { stripe } = fakeStripe({ updateError: new Error("boom") });
      const row = await makePromo();
      const result = await reactivateDiscount({ db, stripe }, row.id);
      expect(result.message).toBe("Stripe couldn't turn the code on. The code is still off. Please try again.");
    });

    it("won't switch on a one-time code from here", async () => {
      const { stripe } = fakeStripe();
      const issued = await createOneTimeCode({ db, stripe }, { amountOffCents: 500, sourceOrderId: await makeOrder() });
      const result = await reactivateDiscount({ db, stripe }, issued.id);
      expect(result.status).toBe("error");
    });
  });

  describe("times used", () => {
    it("counts orders, not Stripe, and gives 0 for an unused code", async () => {
      const used = await makePromo({ active: true });
      const unused = await makePromo({ active: true });
      await makeOrder({ discountCodeId: used.id, discountCode: used.code });
      await makeOrder({ discountCodeId: used.id, discountCode: used.code });
      const counts = await timesUsed(db, [used.id, unused.id]);
      expect(counts.get(used.id)).toBe(2);
      expect(counts.get(unused.id)).toBe(0);
    });
  });

  describe("listOneTimeCodes", () => {
    it("searches by order number, shows newest first and pages 25 at a time", async () => {
      const { stripe } = fakeStripe();
      const orderId = await makeOrder();
      const codes: string[] = [];
      for (let i = 0; i < 26; i++) {
        codes.push((await createOneTimeCode({ db, stripe }, { amountOffCents: 100 + i, sourceOrderId: orderId })).code);
      }

      const first = await listOneTimeCodes(db, `MM-${orderId}`, 1);
      expect(first.rows).toHaveLength(25);
      expect(first.hasNext).toBe(true);
      expect(first.rows[0].code).toBe(codes[25]);
      expect(first.rows.every((r) => r.kind === "store_credit" && r.sourceOrderId === orderId)).toBe(true);

      const second = await listOneTimeCodes(db, `MM-${orderId}`, 2);
      expect(second.rows.map((r) => r.code)).toEqual([codes[0]]);
      expect(second.hasNext).toBe(false);
    });

    it("searches by part of a code, in any case, and never lists promo codes", async () => {
      const { stripe } = fakeStripe();
      const issued = await createOneTimeCode({ db, stripe }, { amountOffCents: 700, sourceOrderId: await makeOrder() });
      await makePromo({ code: `${promoPrefix}CREDITLOOK` });

      const hit = await listOneTimeCodes(db, issued.code.slice(2, 10).toLowerCase(), 1);
      expect(hit.rows.map((r) => r.code)).toContain(issued.code);
      const all = await listOneTimeCodes(db, "CREDIT", 1);
      expect(all.rows.map((r) => r.code)).not.toContain(`${promoPrefix}CREDITLOOK`);
      expect((await listOneTimeCodes(db, "%", 1)).rows).toEqual([]);
    });

    it("reports which order used a code, and finds it by that order number", async () => {
      const { stripe } = fakeStripe();
      const issued = await createOneTimeCode({ db, stripe }, { amountOffCents: 300, sourceOrderId: await makeOrder() });
      const usedOn = await makeOrder({ discountCodeId: issued.id, discountCode: issued.code });

      const { rows } = await listOneTimeCodes(db, `MM-${usedOn}`, 1);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ code: issued.code, usedOnOrderId: usedOn });
    });
  });

  describe("turnOffOneTimeCode", () => {
    it("turns off in Stripe, then saves the reason", async () => {
      const { stripe, mocks } = fakeStripe();
      const issued = await createOneTimeCode({ db, stripe }, { amountOffCents: 500, sourceOrderId: await makeOrder() });

      const result = await turnOffOneTimeCode({ db, stripe }, issued.id);

      expect(result.status).toBe("success");
      const [promoId] = mocks.promotionCodes.update.mock.calls.at(-1) ?? [];
      expect(promoId).toMatch(new RegExp(`^promo_${run}`));
      const [row] = await testDb.select().from(discountCodes).where(eq(discountCodes.id, issued.id));
      expect(row).toMatchObject({ active: false, deactivatedReason: "Turned off by an admin" });
      expect((await turnOffOneTimeCode({ db, stripe }, issued.id)).message).toMatch(/already off/);
    });

    it("leaves a used code alone and keeps the row when Stripe fails", async () => {
      const { stripe } = fakeStripe();
      const used = await createOneTimeCode({ db, stripe }, { amountOffCents: 500, sourceOrderId: await makeOrder() });
      await makeOrder({ discountCodeId: used.id, discountCode: used.code });
      expect((await turnOffOneTimeCode({ db, stripe }, used.id)).message).toMatch(/already been used/);

      const failing = fakeStripe({ updateError: { type: "StripeConnectionError", message: "offline" } });
      const other = await createOneTimeCode({ db, stripe: failing.stripe }, { amountOffCents: 500, sourceOrderId: await makeOrder() });
      const result = await turnOffOneTimeCode({ db, stripe: failing.stripe }, other.id);
      expect(result.status).toBe("error");
      expect((await testDb.select().from(discountCodes).where(eq(discountCodes.id, other.id)))[0]).toMatchObject({
        active: true,
        deactivatedReason: null,
      });
    });

    it("says it could not turn the code off (not create it) when Stripe fails in an unknown way", async () => {
      const { stripe } = fakeStripe();
      const failing = fakeStripe({ updateError: new Error("boom") });
      const code = await createOneTimeCode({ db, stripe }, { amountOffCents: 500, sourceOrderId: await makeOrder() });
      const result = await turnOffOneTimeCode({ db, stripe: failing.stripe }, code.id);
      expect(result.message).toBe("Stripe couldn't turn the code off. The code is still as it was. Please try again.");
      const conn = fakeStripe({ updateError: { type: "StripeConnectionError", message: "offline" } });
      expect((await turnOffOneTimeCode({ db, stripe: conn.stripe }, code.id)).message).toBe(
        "We couldn't reach Stripe just now. The code is still as it was. Please try again in a minute.",
      );
    });
  });
});
