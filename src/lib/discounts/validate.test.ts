import { like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { customers, discountCodes, orders, type Db } from "@/lib/db";
import type { DiscountKind } from "@/lib/db/schema";
import {
  DISCOUNT_INVALID_MESSAGE,
  DISCOUNT_SIGN_IN_MESSAGE,
  normalizeDiscountCode,
} from "./code";
import { validateDiscountCode } from "./validate";

// Guests may use the sitewide sale codes (./guest-codes.ts). The tests name their own codes, so the
// list is swapped for one they can add to.
const guestCodes = vi.hoisted(() => new Set<string>());
vi.mock("./guest-codes", () => ({ isGuestPromoCode: (code: string) => guestCodes.has(code.toUpperCase()) }));

describe("normalizeDiscountCode", () => {
  it("trims and upper-cases", () => {
    expect(normalizeDiscountCode("  spring10 ")).toBe("SPRING10");
    expect(normalizeDiscountCode("Thanks-7k2")).toBe("THANKS-7K2");
  });

  it.each([undefined, null, 5, "", "   ", "A".repeat(21), "has space", "semi;colon", "émoji", "a%b", "<b>"])(
    "rejects %j",
    (raw) => {
      expect(normalizeDiscountCode(raw)).toBeNull();
    },
  );

  it("accepts exactly 20 characters", () => {
    expect(normalizeDiscountCode("a".repeat(20))).toBe("A".repeat(20));
  });
});

const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!databaseUrl)("validateDiscountCode (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const prefix = `VAL${run.toUpperCase()}`;
  let counter = 0;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `cs_test_val_${run}_%`));
    await testDb.delete(discountCodes).where(like(discountCodes.code, `${prefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `val-${run}-%`));
    await pool.end();
  });

  async function makeCustomer() {
    const n = ++counter;
    const [row] = await testDb
      .insert(customers)
      .values({ cognitoSub: `val-${run}-${n}`, email: `val-${run}-${n}@example.com` })
      .returning();
    return row.id;
  }

  async function makeCode(
    kind: DiscountKind,
    overrides: Partial<typeof discountCodes.$inferInsert> = {},
  ) {
    const n = ++counter;
    const [row] = await testDb
      .insert(discountCodes)
      .values({
        code: `${prefix}${n}`,
        kind,
        stripePromotionCodeId: `promo_val_${run}_${n}`,
        stripeCouponId: `coupon_val_${run}_${n}`,
        percentOff: 10,
        ...overrides,
      })
      .returning();
    return row;
  }

  /** An order that carries the code (as the webhook records it). */
  async function useCode(
    codeId: number,
    customerId: number | null,
    overrides: Partial<typeof orders.$inferInsert> = {},
  ) {
    const n = ++counter;
    const [row] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_val_${run}_${n}`,
        email: "buyer@example.com",
        customerId,
        discountCodeId: codeId,
        subtotalCents: 2500,
        totalCents: 2500,
        ...overrides,
      })
      .returning();
    return row;
  }

  const refused = { ok: false, reason: "invalid", message: DISCOUNT_INVALID_MESSAGE };

  describe.each(["promo", "thank_you", "store_credit"] as const)("%s codes", (kind) => {
    it("accepts an unused code from a signed-in customer, in any case", async () => {
      const customerId = await makeCustomer();
      const code = await makeCode(kind);
      const check = await validateDiscountCode(db, code.code.toLowerCase(), { customerId });
      expect(check).toEqual({
        ok: true,
        discount: {
          id: code.id,
          code: code.code,
          kind,
          stripePromotionCodeId: code.stripePromotionCodeId,
          percentOff: 10,
          amountOffCents: null,
        },
      });
    });

    it("answers a guest: promo codes need a sign-in, single-use codes work", async () => {
      const code = await makeCode(kind);
      const check = await validateDiscountCode(db, code.code, { customerId: null });
      if (kind === "promo") {
        expect(check).toEqual({ ok: false, reason: "sign_in", message: DISCOUNT_SIGN_IN_MESSAGE });
      } else {
        expect(check.ok).toBe(true);
      }
    });

    it("refuses an expired code", async () => {
      const code = await makeCode(kind, { expiresAt: new Date(Date.now() - 1000) });
      expect(await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).toEqual(refused);
      // A guest is told the same, never "sign in", so expiry can't be probed.
      expect(await validateDiscountCode(db, code.code, { customerId: null })).toEqual(refused);
    });

    it("refuses a code switched off, one switched off by the store, and one not started yet", async () => {
      const customerId = await makeCustomer();
      const off = await makeCode(kind, { active: false });
      const reason = await makeCode(kind, { deactivatedReason: "Order canceled" });
      const waiting = await makeCode(kind, { active: true, activatesAt: new Date(Date.now() + DAY) });
      for (const code of [off, reason, waiting]) {
        expect(await validateDiscountCode(db, code.code, { customerId })).toEqual(refused);
        expect(await validateDiscountCode(db, code.code, { customerId: null })).toEqual(refused);
      }
    });

    it("accepts a code whose start time has passed and whose expiry is ahead", async () => {
      const code = await makeCode(kind, {
        activatesAt: new Date(Date.now() - DAY),
        expiresAt: new Date(Date.now() + DAY),
      });
      expect((await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).ok).toBe(true);
    });

    it("refuses a code with no Stripe promotion code yet", async () => {
      const code = await makeCode(kind, { stripePromotionCodeId: null });
      expect(await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).toEqual(refused);
    });
  });

  it("refuses an unknown code, and text that can't be a code", async () => {
    const customerId = await makeCustomer();
    expect(await validateDiscountCode(db, `${prefix}NOPE`, { customerId })).toEqual(refused);
    for (const raw of ["", "A".repeat(21), "bad code", undefined, "x'; drop table orders; --"]) {
      expect(await validateDiscountCode(db, raw, { customerId })).toEqual(refused);
    }
  });

  describe("a cart with sale items (codes reach them too)", () => {
    const allSale = [{ totalCents: 9180, onSale: true }];
    const mixed = [...allSale, { totalCents: 2800, onSale: false }];
    it.each(["promo", "thank_you", "welcome"] as const)(
      "accepts a %s code on an all-sale cart, a mixed cart and a cart check with no lines",
      async (kind) => {
        const owner = await makeCustomer();
        const code = await makeCode(kind, { issuedToCustomerId: owner });
        expect((await validateDiscountCode(db, code.code, { customerId: owner, lines: allSale })).ok).toBe(true);
        expect((await validateDiscountCode(db, code.code, { customerId: owner, lines: mixed })).ok).toBe(true);
        expect((await validateDiscountCode(db, code.code, { customerId: owner })).ok).toBe(true);
      },
    );

    it("accepts store credit on an all-sale cart", async () => {
      const code = await makeCode("store_credit", { percentOff: null, amountOffCents: 2500 });
      expect((await validateDiscountCode(db, code.code, { customerId: null, lines: allSale })).ok).toBe(true);
    });

    it("still gives the generic message for a bad code on an all-sale cart", async () => {
      const customerId = await makeCustomer();
      const expired = await makeCode("promo", { expiresAt: new Date(Date.now() - 1000) });
      expect(await validateDiscountCode(db, expired.code, { customerId, lines: allSale })).toEqual(refused);
      expect(await validateDiscountCode(db, `${prefix}NOPE`, { customerId, lines: allSale })).toEqual(refused);
    });

    it("still asks a guest to sign in for a promo code on an all-sale cart", async () => {
      const code = await makeCode("promo");
      expect(await validateDiscountCode(db, code.code, { customerId: null, lines: allSale })).toEqual({
        ok: false,
        reason: "sign_in",
        message: DISCOUNT_SIGN_IN_MESSAGE,
      });
    });
  });

  describe.each(["thank_you", "store_credit"] as const)("a single-use %s code", (kind) => {
    it("is refused once any order used it, for signed-in customers and guests alike", async () => {
      const code = await makeCode(kind);
      await useCode(code.id, null);
      expect(await validateDiscountCode(db, code.code, { customerId: null })).toEqual(refused);
      expect(await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).toEqual(refused);
    });

    it("is still refused when the order that used it was refunded (Stripe counted the redemption)", async () => {
      const code = await makeCode(kind);
      await useCode(code.id, null, { paymentStatus: "refunded", fulfillmentStatus: "canceled" });
      expect(await validateDiscountCode(db, code.code, { customerId: null })).toEqual(refused);
    });
  });

  describe("a welcome code", () => {
    it("works for the account it was issued to, once", async () => {
      const owner = await makeCustomer();
      const code = await makeCode("welcome", { issuedToCustomerId: owner });
      const check = await validateDiscountCode(db, code.code, { customerId: owner });
      expect(check.ok).toBe(true);
      await useCode(code.id, owner);
      expect(await validateDiscountCode(db, code.code, { customerId: owner })).toEqual(refused);
    });

    it("is refused for another signed-in account with the generic message", async () => {
      const code = await makeCode("welcome", { issuedToCustomerId: await makeCustomer() });
      expect(await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).toEqual(refused);
    });

    it("asks a guest to sign in", async () => {
      const code = await makeCode("welcome", { issuedToCustomerId: await makeCustomer() });
      expect(await validateDiscountCode(db, code.code, { customerId: null })).toEqual({
        ok: false,
        reason: "sign_in",
        message: DISCOUNT_SIGN_IN_MESSAGE,
      });
    });

    it("is refused for everyone when its owner's account is gone", async () => {
      const code = await makeCode("welcome", { issuedToCustomerId: null });
      expect(await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).toEqual(refused);
    });
  });

  describe("a promo code", () => {
    it("works for a guest when it is a sitewide sale code, however many guest orders used it", async () => {
      const code = await makeCode("promo", { percentOff: 35 });
      guestCodes.add(code.code.toUpperCase());
      await useCode(code.id, null);
      await useCode(code.id, null);
      const check = await validateDiscountCode(db, code.code, { customerId: null });
      expect(check).toMatchObject({ ok: true, discount: { id: code.id, percentOff: 35 } });

      // A signed-in customer keeps the once-per-account rule.
      const customer = await makeCustomer();
      expect((await validateDiscountCode(db, code.code, { customerId: customer })).ok).toBe(true);
      await useCode(code.id, customer);
      expect(await validateDiscountCode(db, code.code, { customerId: customer })).toEqual(refused);
    });

    it("is refused for a customer with a paid order that used it, but not for other customers", async () => {
      const code = await makeCode("promo");
      const first = await makeCustomer();
      await useCode(code.id, first);
      expect(await validateDiscountCode(db, code.code, { customerId: first })).toEqual(refused);
      expect((await validateDiscountCode(db, code.code, { customerId: await makeCustomer() })).ok).toBe(true);
    });

    it("counts a partially refunded or shipped order as used", async () => {
      const code = await makeCode("promo");
      const partial = await makeCustomer();
      await useCode(code.id, partial, { paymentStatus: "partially_refunded" });
      const shipped = await makeCustomer();
      await useCode(code.id, shipped, { fulfillmentStatus: "shipped" });
      expect(await validateDiscountCode(db, code.code, { customerId: partial })).toEqual(refused);
      expect(await validateDiscountCode(db, code.code, { customerId: shipped })).toEqual(refused);
    });

    it("gives the use back when the order was canceled and refunded", async () => {
      const code = await makeCode("promo");
      const customerId = await makeCustomer();
      await useCode(code.id, customerId, { paymentStatus: "refunded", fulfillmentStatus: "canceled" });
      expect((await validateDiscountCode(db, code.code, { customerId })).ok).toBe(true);
    });

    it("is not blocked by the same customer's use of a different code", async () => {
      const used = await makeCode("promo");
      const other = await makeCode("promo");
      const customerId = await makeCustomer();
      await useCode(used.id, customerId);
      expect((await validateDiscountCode(db, other.code, { customerId })).ok).toBe(true);
    });

    it("stops at maxRedemptions, counted across every customer's recorded orders", async () => {
      const code = await makeCode("promo", { maxRedemptions: 2 });
      await useCode(code.id, await makeCustomer());
      const third = await makeCustomer();
      expect((await validateDiscountCode(db, code.code, { customerId: third })).ok).toBe(true);
      await useCode(code.id, await makeCustomer());
      expect(await validateDiscountCode(db, code.code, { customerId: third })).toEqual(refused);
    });

    it("gives signed-in admins no exemption: the check only sees the customer id", async () => {
      // An admin is just a customer row. Using the code once uses up their one use.
      const code = await makeCode("promo");
      const admin = await makeCustomer();
      expect((await validateDiscountCode(db, code.code, { customerId: admin })).ok).toBe(true);
      await useCode(code.id, admin);
      expect(await validateDiscountCode(db, code.code, { customerId: admin })).toEqual(refused);
    });

    it("reports a dollar-off code's amount", async () => {
      const code = await makeCode("promo", { percentOff: null, amountOffCents: 500 });
      const check = await validateDiscountCode(db, code.code, { customerId: await makeCustomer() });
      expect(check).toMatchObject({ ok: true, discount: { percentOff: null, amountOffCents: 500 } });
    });
  });

  it("uses the injected clock for start and expiry", async () => {
    const customerId = await makeCustomer();
    const code = await makeCode("promo", {
      activatesAt: new Date("2030-01-01T00:00:00Z"),
      expiresAt: new Date("2030-02-01T00:00:00Z"),
    });
    const at = (iso: string) => ({ customerId, now: new Date(iso) });
    expect(await validateDiscountCode(db, code.code, at("2029-12-31T23:59:59Z"))).toEqual(refused);
    expect((await validateDiscountCode(db, code.code, at("2030-01-15T00:00:00Z"))).ok).toBe(true);
    expect(await validateDiscountCode(db, code.code, at("2030-02-01T00:00:00Z"))).toEqual(refused);
  });
});
