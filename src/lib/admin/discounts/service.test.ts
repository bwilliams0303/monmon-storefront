import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { discountCodes, type Db } from "@/lib/db";
import { discountFormSchema, endOfDayIn } from "./parse";
import { createDiscount, deactivateDiscount, stripeFailureMessage, type DiscountStripe } from "./service";

const input = {
  code: "SPRING10",
  percentOff: 10,
  amountOffCents: null,
  expiresAt: new Date("2030-01-01T00:00:00Z"),
  maxRedemptions: 50,
};

function fakeStripe(overrides: { couponError?: unknown; promoError?: unknown; updateError?: unknown } = {}) {
  const calls: string[] = [];
  const stripe = {
    coupons: {
      create: vi.fn(async () => {
        calls.push("coupon.create");
        if (overrides.couponError) throw overrides.couponError;
        return { id: "coupon_1" };
      }),
      del: vi.fn(async () => {
        calls.push("coupon.del");
        return { id: "coupon_1", deleted: true };
      }),
    },
    promotionCodes: {
      create: vi.fn(async () => {
        calls.push("promo.create");
        if (overrides.promoError) throw overrides.promoError;
        return { id: "promo_1" };
      }),
      update: vi.fn(async () => {
        calls.push("promo.update");
        if (overrides.updateError) throw overrides.updateError;
        return { id: "promo_1" };
      }),
      list: vi.fn(),
    },
  };
  return { stripe: stripe as unknown as DiscountStripe, calls, mocks: stripe };
}

/** A db that records inserts and can be told a code already exists. */
function fakeDb(options: { existing?: boolean; insertError?: boolean; row?: Record<string, unknown> } = {}) {
  const inserted: unknown[] = [];
  const updated: unknown[] = [];
  const db = {
    select: () => ({
      from: () => ({
        where: async () => (options.row ? [options.row] : options.existing ? [{ id: 1 }] : []),
      }),
    }),
    insert: () => ({
      values: async (values: unknown) => {
        if (options.insertError) throw new Error("db down");
        inserted.push(values);
      },
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: async () => {
          updated.push(values);
        },
      }),
    }),
  };
  return { db: db as unknown as Db, inserted, updated };
}

describe("createDiscount (Stripe first, then the row)", () => {
  it("creates the coupon, then the promotion code, then writes the row with both Stripe ids", async () => {
    const { stripe, calls, mocks } = fakeStripe();
    const { db, inserted } = fakeDb();

    const result = await createDiscount({ db, stripe }, input);

    expect(result.status).toBe("success");
    expect(calls).toEqual(["coupon.create", "promo.create"]);
    expect(mocks.coupons.create).toHaveBeenCalledWith(
      expect.objectContaining({ percent_off: 10, duration: "once" }),
    );
    expect(mocks.promotionCodes.create).toHaveBeenCalledWith({
      promotion: { type: "coupon", coupon: "coupon_1" },
      code: "SPRING10",
      expires_at: Math.floor(input.expiresAt.getTime() / 1000),
      max_redemptions: 50,
    });
    expect(inserted).toEqual([
      expect.objectContaining({
        code: "SPRING10",
        stripeCouponId: "coupon_1",
        stripePromotionCodeId: "promo_1",
        percentOff: 10,
        amountOffCents: null,
        active: true,
      }),
    ]);
  });

  it("sends a dollar amount as USD cents", async () => {
    const { stripe, mocks } = fakeStripe();
    await createDiscount(
      { db: fakeDb().db, stripe },
      { ...input, percentOff: null, amountOffCents: 500, expiresAt: null, maxRedemptions: null },
    );
    expect(mocks.coupons.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount_off: 500, currency: "usd" }),
    );
    expect(mocks.promotionCodes.create).toHaveBeenCalledWith({
      promotion: { type: "coupon", coupon: "coupon_1" },
      code: "SPRING10",
    });
  });

  it("writes no row when Stripe fails to create the coupon", async () => {
    const { stripe } = fakeStripe({ couponError: { type: "StripeAuthenticationError", message: "Invalid API Key" } });
    const { db, inserted } = fakeDb();

    const result = await createDiscount({ db, stripe }, input);

    expect(result.status).toBe("error");
    expect(result.message).toMatch(/Stripe key/);
    expect(result.message).not.toMatch(/Invalid API Key/);
    expect(inserted).toEqual([]);
  });

  it("writes no row, and removes the coupon, when the promotion code fails", async () => {
    const { stripe, calls } = fakeStripe({
      promoError: { type: "StripeInvalidRequestError", message: "Code already exists." },
    });
    const { db, inserted } = fakeDb();

    const result = await createDiscount({ db, stripe }, input);

    expect(result.status).toBe("error");
    expect(result.message).toContain("Code already exists.");
    expect(calls).toEqual(["coupon.create", "promo.create", "coupon.del"]);
    expect(inserted).toEqual([]);
  });

  it("switches the Stripe code back off if saving the row fails", async () => {
    const { stripe, calls } = fakeStripe();
    const { db } = fakeDb({ insertError: true });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await createDiscount({ db, stripe }, input);

    expect(result.status).toBe("error");
    expect(calls).toEqual(["coupon.create", "promo.create", "promo.update", "coupon.del"]);
  });

  it("doesn't call Stripe at all when the code already exists here", async () => {
    const { stripe, calls } = fakeStripe();
    const result = await createDiscount({ db: fakeDb({ existing: true }).db, stripe }, input);
    expect(result.status).toBe("error");
    expect(result.fieldErrors?.code).toBeDefined();
    expect(calls).toEqual([]);
  });
});

describe("deactivateDiscount (Stripe first, then the row)", () => {
  const row = { id: 3, code: "SPRING10", active: true, stripePromotionCodeId: "promo_1" };

  it("sets the promotion code inactive at Stripe and the row inactive", async () => {
    const { stripe, mocks } = fakeStripe();
    const { db, updated } = fakeDb({ row });

    const result = await deactivateDiscount({ db, stripe }, 3);

    expect(result.status).toBe("success");
    expect(mocks.promotionCodes.update).toHaveBeenCalledWith("promo_1", { active: false });
    expect(updated).toEqual([{ active: false }]);
  });

  it("leaves the row alone when Stripe fails", async () => {
    const { stripe } = fakeStripe({ updateError: { type: "StripeConnectionError", message: "offline" } });
    const { db, updated } = fakeDb({ row });

    const result = await deactivateDiscount({ db, stripe }, 3);

    expect(result.status).toBe("error");
    expect(result.message).toMatch(/still on/);
    expect(updated).toEqual([]);
  });

  it("does nothing for a code that is already off", async () => {
    const { stripe, mocks } = fakeStripe();
    const { db, updated } = fakeDb({ row: { ...row, active: false } });
    const result = await deactivateDiscount({ db, stripe }, 3);
    expect(result.status).toBe("success");
    expect(mocks.promotionCodes.update).not.toHaveBeenCalled();
    expect(updated).toEqual([]);
  });
});

describe("failure sentences at each call site", () => {
  const row = { id: 3, code: "SPRING10", active: true, stripePromotionCodeId: "promo_1" };
  const unknown = new Error("boom");

  it("create: fallback and auth keep their old wording", async () => {
    const fallback = fakeStripe({ couponError: unknown });
    expect((await createDiscount({ db: fakeDb().db, stripe: fallback.stripe }, input)).message).toBe(
      "Stripe couldn't create the code. Nothing was saved. Please try again.",
    );
    const auth = fakeStripe({ couponError: { type: "StripeAuthenticationError", message: "x" } });
    expect((await createDiscount({ db: fakeDb().db, stripe: auth.stripe }, input)).message).toBe(
      "We couldn't sign in to Stripe. Ask your developer to check the Stripe key. Nothing was saved.",
    );
  });

  it("turn off: the fallback names turning the code off, not creating it", async () => {
    const { stripe } = fakeStripe({ updateError: unknown });
    const result = await deactivateDiscount({ db: fakeDb({ row }).db, stripe }, 3);
    expect(result.message).toBe("Stripe couldn't turn the code off. The code is still on. Please try again.");
  });

  it("turn off: the auth and connection branches say the code is still on", async () => {
    const auth = fakeStripe({ updateError: { type: "StripeAuthenticationError", message: "x" } });
    expect((await deactivateDiscount({ db: fakeDb({ row }).db, stripe: auth.stripe }, 3)).message).toBe(
      "We couldn't sign in to Stripe. Ask your developer to check the Stripe key. The code is still on.",
    );
    const conn = fakeStripe({ updateError: { type: "StripeConnectionError", message: "x" } });
    expect((await deactivateDiscount({ db: fakeDb({ row }).db, stripe: conn.stripe }, 3)).message).toBe(
      "We couldn't reach Stripe just now. The code is still on. Please try again in a minute.",
    );
    const invalid = fakeStripe({ updateError: { type: "StripeInvalidRequestError", message: "Nope." } });
    expect((await deactivateDiscount({ db: fakeDb({ row }).db, stripe: invalid.stripe }, 3)).message).toBe(
      "Stripe didn't accept that: Nope. The code is still on.",
    );
  });
});

describe("stripeFailureMessage", () => {
  it("never leaks raw Stripe auth errors", () => {
    expect(stripeFailureMessage({ type: "StripeAuthenticationError", message: "Invalid API Key provided: sk_test_***abc" })).not.toMatch(/sk_test/);
  });
  it("has a generic fallback", () => {
    expect(stripeFailureMessage(new Error("boom"))).toMatch(/Nothing was saved/);
  });
});

describe("discount form", () => {
  const good = { code: "spring10", kind: "percent", value: "10", expires: "", maxRedemptions: "" };

  it("upper-cases the code and reads percent and dollar amounts", () => {
    expect(discountFormSchema.parse(good)).toMatchObject({ code: "SPRING10", percentOff: 10, amountOffCents: null });
    expect(discountFormSchema.parse({ ...good, kind: "amount", value: "5.50" })).toMatchObject({
      percentOff: null,
      amountOffCents: 550,
    });
  });

  it.each([
    [{ code: "no spaces" }, "code"],
    [{ code: "ab" }, "code"],
    [{ value: "0" }, "value"],
    [{ value: "101" }, "value"],
    [{ value: "10.5" }, "value"],
    [{ kind: "amount", value: "-5" }, "value"],
    [{ expires: "2020-01-01" }, "expires"],
    [{ expires: "2030-02-31" }, "expires"],
    [{ maxRedemptions: "0" }, "maxRedemptions"],
    [{ maxRedemptions: "ten" }, "maxRedemptions"],
  ])("rejects %j", (override, field) => {
    const result = discountFormSchema.safeParse({ ...good, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path[0]).toBe(field);
  });

  it("ends the expiry day at 23:59:59 Mountain Time (across daylight saving)", () => {
    expect(endOfDayIn("2030-07-04")?.toISOString()).toBe("2030-07-05T05:59:59.000Z"); // MDT, UTC-6
    expect(endOfDayIn("2030-12-31")?.toISOString()).toBe("2031-01-01T06:59:59.000Z"); // MST, UTC-7
    expect(endOfDayIn("nonsense")).toBeNull();
  });
});

describe.skipIf(!databaseUrl)("discount codes with a real database", () => {
  const { pool, db } = createTestDb();
  const code = `T${tag().toUpperCase()}`;
  afterAll(async () => {
    await db.delete(discountCodes).where(eq(discountCodes.code, code));
    await pool.end();
  });

  it("stores both Stripe ids, then deactivates in Stripe and the database", async () => {
    const { stripe, mocks } = fakeStripe();
    const deps = { db: db as unknown as Db, stripe };

    expect((await createDiscount(deps, { ...input, code })).status).toBe("success");
    const [row] = await db.select().from(discountCodes).where(eq(discountCodes.code, code));
    expect(row).toMatchObject({
      stripeCouponId: "coupon_1",
      stripePromotionCodeId: "promo_1",
      percentOff: 10,
      active: true,
    });

    expect((await deactivateDiscount(deps, row.id)).status).toBe("success");
    expect(mocks.promotionCodes.update).toHaveBeenCalledWith("promo_1", { active: false });
    const [after] = await db.select().from(discountCodes).where(eq(discountCodes.code, code));
    expect(after.active).toBe(false);
  });
});
