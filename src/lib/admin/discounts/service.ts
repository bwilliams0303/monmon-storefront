import "server-only";
import { reportError } from "@/lib/monitoring";
import { count, desc, eq, inArray } from "drizzle-orm";
import { fail, ok, type ActionState } from "@/lib/admin/catalog/parse";
import { discountCodes, orders, type Db, type DiscountCode } from "@/lib/db";
import type { OneTimeStripe } from "@/lib/discounts/one-time";
import type { DiscountInput } from "./parse";

/** The bits of the Stripe client this module uses (tests pass a fake). */
export type DiscountStripe = OneTimeStripe;

type Deps = { db: Db; stripe: DiscountStripe };

/** What was being attempted and what state things were left in, for the sentences an admin reads. */
export type StripeFailureContext = { action: string; outcome: string };

const CREATE_FAILURE: StripeFailureContext = { action: "create the code", outcome: "Nothing was saved." };

/** Turns a Stripe failure into words an admin can act on. */
export function stripeFailureMessage(error: unknown, { action, outcome }: StripeFailureContext = CREATE_FAILURE): string {
  const e = error as { type?: string; message?: string };
  if (e?.type === "StripeAuthenticationError" || e?.type === "StripePermissionError") {
    return `We couldn't sign in to Stripe. Ask your developer to check the Stripe key. ${outcome}`;
  }
  if (e?.type === "StripeConnectionError" || e?.type === "StripeAPIError" || e?.type === "StripeRateLimitError") {
    return `We couldn't reach Stripe just now. ${outcome} Please try again in a minute.`;
  }
  if (e?.type === "StripeInvalidRequestError" && e.message) {
    return `Stripe didn't accept that: ${e.message} ${outcome}`;
  }
  return `Stripe couldn't ${action}. ${outcome} Please try again.`;
}

/**
 * Creates a discount in Stripe (a coupon, then a promotion code on it) and only then
 * records it in our table with both Stripe ids. If Stripe fails nothing is written; if
 * the database write fails the Stripe objects are switched off again.
 */
export async function createDiscount(
  { db, stripe }: Deps,
  input: DiscountInput,
): Promise<ActionState> {
  const [existing] = await db
    .select({ id: discountCodes.id })
    .from(discountCodes)
    .where(eq(discountCodes.code, input.code));
  if (existing) {
    return fail("Please fix the highlighted fields.", { code: "You already have a discount with this code." });
  }

  let couponId: string | undefined;
  let promotionCodeId: string | undefined;
  try {
    const coupon = await stripe.coupons.create({
      ...(input.percentOff !== null
        ? { percent_off: input.percentOff }
        : { amount_off: input.amountOffCents ?? 0, currency: "usd" }),
      duration: "once",
      name: input.code,
    });
    couponId = coupon.id;
    const promotion = await stripe.promotionCodes.create({
      promotion: { type: "coupon", coupon: coupon.id },
      code: input.code,
      ...(input.expiresAt ? { expires_at: Math.floor(input.expiresAt.getTime() / 1000) } : {}),
      ...(input.maxRedemptions !== null ? { max_redemptions: input.maxRedemptions } : {}),
    });
    promotionCodeId = promotion.id;
  } catch (error) {
    if (couponId && !promotionCodeId) await stripe.coupons.del(couponId).catch(() => {});
    return fail(stripeFailureMessage(error));
  }

  try {
    await db.insert(discountCodes).values({
      code: input.code,
      stripePromotionCodeId: promotionCodeId,
      stripeCouponId: couponId,
      percentOff: input.percentOff,
      amountOffCents: input.amountOffCents,
      active: true,
      expiresAt: input.expiresAt,
      maxRedemptions: input.maxRedemptions,
    });
  } catch (error) {
    reportError(error, { label: "Discount saved in Stripe but not in the database; switching it off" });
    await stripe.promotionCodes
      .update(promotionCodeId, { active: false })
      .catch((stripeError) => reportError(stripeError, { label: `Could not switch off Stripe promotion code ${promotionCodeId}` }));
    await stripe.coupons.del(couponId).catch(() => {});
    return fail("The code couldn't be saved. Nothing was changed. Please try again.");
  }
  return ok(`Created ${input.code}. Signed-in customers can use it in their cart now.`);
}

/** Switches a code off in Stripe first, then in our table. If Stripe fails the row is left as it was. */
export async function deactivateDiscount({ db, stripe }: Deps, id: number): Promise<ActionState> {
  const [row] = await db.select().from(discountCodes).where(eq(discountCodes.id, id));
  if (!row) return fail("That discount no longer exists.");
  if (!row.active) return ok(`${row.code} is already off.`);

  if (row.stripePromotionCodeId) {
    try {
      await stripe.promotionCodes.update(row.stripePromotionCodeId, { active: false });
    } catch (error) {
      return fail(stripeFailureMessage(error, { action: "turn the code off", outcome: "The code is still on." }));
    }
  }
  await db.update(discountCodes).set({ active: false }).where(eq(discountCodes.id, id));
  return ok(`${row.code} is switched off. Customers can't use it anymore.`);
}

/**
 * Switches a code back on. Refuses (with the reason, in plain words) when it has expired or
 * has been used as many times as it allows. Stripe first, then the row; if Stripe refuses
 * the row is left as it was.
 */
export async function reactivateDiscount({ db, stripe }: Deps, id: number): Promise<ActionState> {
  const [row] = await db.select().from(discountCodes).where(eq(discountCodes.id, id));
  if (!row) return fail("That discount no longer exists.");
  if (row.kind !== "promo") return fail("Only shared promo codes can be switched back on here.");
  if (row.active) return ok(`${row.code} is already on.`);
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    return fail(`${row.code} has expired, so it can't be switched back on. Create a new code instead.`);
  }
  const used = (await timesUsed(db, [row.id])).get(row.id) ?? 0;
  if (row.maxRedemptions !== null && used >= row.maxRedemptions) {
    return fail(`${row.code} has already been used the most times it allows, so it can't be switched back on. Create a new code instead.`);
  }
  if (!row.stripePromotionCodeId) return fail("That code isn't set up at Stripe, so it can't be switched on.");

  try {
    await stripe.promotionCodes.update(row.stripePromotionCodeId, { active: true });
  } catch (error) {
    return fail(stripeFailureMessage(error, { action: "turn the code on", outcome: "The code is still off." }));
  }
  await db.update(discountCodes).set({ active: true }).where(eq(discountCodes.id, id));
  return ok(`${row.code} is on again. Signed-in customers can use it in their cart.`);
}

/** How many orders used each code (ids with no orders count 0). Counted here, not asked of Stripe, whose list stops at 100 codes. */
export async function timesUsed(db: Db, ids: number[]): Promise<Map<number, number>> {
  const used = new Map(ids.map((id) => [id, 0]));
  if (ids.length === 0) return used;
  const counts = await db
    .select({ id: orders.discountCodeId, n: count() })
    .from(orders)
    .where(inArray(orders.discountCodeId, ids))
    .groupBy(orders.discountCodeId);
  for (const { id, n } of counts) if (id !== null) used.set(id, n);
  return used;
}

export type DiscountRow = DiscountCode & {
  timesUsed: number;
  expired: boolean;
};

/** The shared promo codes (the ones an admin made), newest first. */
export async function listDiscounts({ db }: Pick<Deps, "db">): Promise<DiscountRow[]> {
  const rows = await db
    .select()
    .from(discountCodes)
    .where(eq(discountCodes.kind, "promo"))
    .orderBy(desc(discountCodes.createdAt), desc(discountCodes.id));
  const used = await timesUsed(db, rows.map((row) => row.id));

  const now = Date.now();
  return rows.map((row) => ({
    ...row,
    timesUsed: used.get(row.id) ?? 0,
    expired: row.expiresAt !== null && row.expiresAt.getTime() <= now,
  }));
}
