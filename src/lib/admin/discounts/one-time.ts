import "server-only";
import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { fail, ok, type ActionState } from "@/lib/admin/catalog/parse";
import { discountCodes, orders, thankYouOffer, type Db, type DiscountCode } from "@/lib/db";
import { escapeLike } from "@/lib/db/like";
import { getThankYouOffer, type OneTimeStripe } from "@/lib/discounts/one-time";
import type { OfferInput } from "./parse";
import { stripeFailureMessage } from "./service";

export const ONE_TIME_CODES_PER_PAGE = 25;

type Deps = { db: Db; stripe: OneTimeStripe };

export type OneTimeRow = DiscountCode & {
  /** The order that used this code, if any. */
  usedOnOrderId: number | null;
};

/** "MM-123" or "mm123" -> 123; null for anything else. */
export function parseOrderNumber(search: string): number | null {
  const match = /^mm-?(\d{1,9})$/i.exec(search.trim());
  return match ? Number(match[1]) : null;
}

/**
 * One page of one-time codes (thank-you and store credit), newest first. `search` matches
 * part of a code, or an order number like MM-123 (the order the code was issued for, or used on).
 */
export async function listOneTimeCodes(db: Db, search: string, page: number) {
  const usedOnOrderId = sql<number | null>`(select min(${orders.id}) from ${orders} where ${orders.discountCodeId} = "discount_codes"."id")`;
  const kindIsOneTime = or(eq(discountCodes.kind, "thank_you"), eq(discountCodes.kind, "store_credit"));

  let match: SQL | undefined;
  const orderId = parseOrderNumber(search);
  if (orderId !== null) {
    match = or(
      eq(discountCodes.sourceOrderId, orderId),
      sql`exists (select 1 from ${orders} where ${orders.discountCodeId} = "discount_codes"."id" and ${orders.id} = ${orderId})`,
    );
  } else if (search) {
    match = ilike(discountCodes.code, `%${escapeLike(search)}%`);
  }

  const rows = await db
    .select({ code: discountCodes, usedOnOrderId })
    .from(discountCodes)
    .where(and(kindIsOneTime, match))
    .orderBy(desc(discountCodes.createdAt), desc(discountCodes.id))
    .limit(ONE_TIME_CODES_PER_PAGE + 1)
    .offset((page - 1) * ONE_TIME_CODES_PER_PAGE);

  return {
    rows: rows.slice(0, ONE_TIME_CODES_PER_PAGE).map((row): OneTimeRow => ({ ...row.code, usedOnOrderId: row.usedOnOrderId })),
    hasNext: rows.length > ONE_TIME_CODES_PER_PAGE,
  };
}

/** Switches a one-time code off for good (Stripe first, then the row). Used or already-off codes are left alone. */
export async function turnOffOneTimeCode({ db, stripe }: Deps, id: number): Promise<ActionState> {
  const [row] = await db.select().from(discountCodes).where(eq(discountCodes.id, id));
  if (!row || row.kind === "promo") return fail("That code no longer exists.");
  const [used] = await db.select({ id: orders.id }).from(orders).where(eq(orders.discountCodeId, id)).limit(1);
  if (used) return fail(`${row.code} has already been used, so there is nothing to turn off.`);
  if (row.deactivatedReason) return ok(`${row.code} is already off.`);

  if (row.stripePromotionCodeId) {
    try {
      await stripe.promotionCodes.update(row.stripePromotionCodeId, { active: false });
    } catch (error) {
      return fail(stripeFailureMessage(error, { action: "turn the code off", outcome: "The code is still as it was." }));
    }
  }
  await db
    .update(discountCodes)
    .set({ active: false, deactivatedReason: "Turned off by an admin" })
    .where(eq(discountCodes.id, id));
  return ok(`${row.code} is turned off. Nobody can use it now.`);
}

/**
 * Saves the thank-you offer. When the amount changes, the saved Stripe coupon is dropped so
 * the next code gets a new coupon with the new amount; codes already sent keep their own.
 */
export async function updateThankYouOffer(db: Db, input: OfferInput): Promise<ActionState> {
  const current = await getThankYouOffer(db);
  const sameAmount =
    current !== null &&
    current.percentOff === input.percentOff &&
    current.amountOffCents === input.amountOffCents;
  await db
    .insert(thankYouOffer)
    .values({
      id: 1,
      enabled: input.enabled,
      percentOff: input.percentOff,
      amountOffCents: input.amountOffCents,
      validDays: input.validDays,
    })
    .onConflictDoUpdate({
      target: thankYouOffer.id,
      set: {
        enabled: input.enabled,
        percentOff: input.percentOff,
        amountOffCents: input.amountOffCents,
        validDays: input.validDays,
        ...(sameAmount ? {} : { stripeCouponId: null }),
      },
    });
  return ok(
    input.enabled
      ? "Saved. New orders will get the updated thank-you code. Codes already sent keep what they were sent with."
      : "Saved. New orders won't get a thank-you code. Codes already sent still work.",
  );
}
