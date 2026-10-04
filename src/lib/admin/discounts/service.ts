import "server-only";
import { desc, eq } from "drizzle-orm";
import type Stripe from "stripe";
import { fail, ok, type ActionState } from "@/lib/admin/catalog/parse";
import { discountCodes, type Db, type DiscountCode } from "@/lib/db";
import type { DiscountInput } from "./parse";

/** The bits of the Stripe client this module uses (tests pass a fake). */
export type DiscountStripe = {
  coupons: Pick<Stripe["coupons"], "create" | "del">;
  promotionCodes: Pick<Stripe["promotionCodes"], "create" | "update" | "list">;
};

type Deps = { db: Db; stripe: DiscountStripe };

/** Turns a Stripe failure into words an admin can act on. */
export function stripeFailureMessage(error: unknown): string {
  const e = error as { type?: string; message?: string };
  if (e?.type === "StripeAuthenticationError" || e?.type === "StripePermissionError") {
    return "We couldn't sign in to Stripe. Ask your developer to check the Stripe key. Nothing was saved.";
  }
  if (e?.type === "StripeConnectionError" || e?.type === "StripeAPIError" || e?.type === "StripeRateLimitError") {
    return "We couldn't reach Stripe just now. Nothing was saved. Please try again in a minute.";
  }
  if (e?.type === "StripeInvalidRequestError" && e.message) {
    return `Stripe didn't accept that: ${e.message} Nothing was saved.`;
  }
  return "Stripe couldn't create the code. Nothing was saved. Please try again.";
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
    console.error("Discount saved in Stripe but not in the database; switching it off:", error);
    await stripe.promotionCodes.update(promotionCodeId, { active: false }).catch(() => {});
    await stripe.coupons.del(couponId).catch(() => {});
    return fail("The code couldn't be saved. Nothing was changed. Please try again.");
  }
  return ok(`Created ${input.code}. Customers can use it at checkout now.`);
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
      return fail(stripeFailureMessage(error).replace("Nothing was saved.", "The code is still on."));
    }
  }
  await db.update(discountCodes).set({ active: false }).where(eq(discountCodes.id, id));
  return ok(`${row.code} is switched off. Customers can't use it anymore.`);
}

export type DiscountRow = DiscountCode & {
  /** Null when Stripe couldn't be asked. */
  timesRedeemed: number | null;
  expired: boolean;
};

export async function listDiscounts({ db, stripe }: Deps): Promise<DiscountRow[]> {
  const rows = await db.select().from(discountCodes).orderBy(desc(discountCodes.createdAt), desc(discountCodes.id));

  const redeemed = new Map<string, number>();
  let stripeOk = true;
  if (rows.some((r) => r.stripePromotionCodeId)) {
    try {
      const page = await stripe.promotionCodes.list({ limit: 100 });
      for (const promo of page.data) redeemed.set(promo.id, promo.times_redeemed);
    } catch {
      stripeOk = false;
    }
  }

  const now = Date.now();
  return rows.map((row) => ({
    ...row,
    timesRedeemed:
      stripeOk && row.stripePromotionCodeId ? (redeemed.get(row.stripePromotionCodeId) ?? null) : null,
    expired: row.expiresAt !== null && row.expiresAt.getTime() <= now,
  }));
}
