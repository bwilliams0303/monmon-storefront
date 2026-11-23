import { and, count, eq, ne, sql, type SQL } from "drizzle-orm";
import { discountCodes, orders, type Db } from "@/lib/db";
import type { DiscountKind } from "@/lib/db/schema";
import { DISCOUNT_INVALID_MESSAGE, DISCOUNT_SIGN_IN_MESSAGE, normalizeDiscountCode } from "./code";
import { isGuestPromoCode } from "./guest-codes";
import { codeReachesNothing, DISCOUNT_SALE_MESSAGE, type DiscountLine } from "./sale";

// The one place that decides whether a customer may use a discount code. The cart's Apply button
// and the start of checkout both call it, so a code is checked twice on the way to Stripe; the
// Stripe webhook adds a third, last-resort check (src/lib/orders/discount.ts).
//
// Reusable `promo` codes need a signed-in customer and work once per account, except the sitewide
// sale codes in ./guest-codes.ts, which guests may use as well. Single-use
// `thank_you` / `store_credit` codes are mailed to guest orders too, so guests may use them; they
// can be redeemed once in total. A `welcome` code is single-use too, but only the signed-in account
// it was issued to may use it.
//
// Codes reach sale items too (owner, 2026-11-20). The old rule (codes skip sale items, an all-sale
// cart is refused with its own message) is switched off by CODES_SKIP_SALE_ITEMS in ./sale.ts; while
// it is off, the sale refusal below never happens.

/** What checkout needs from a code that passed. */
export type ValidDiscount = {
  id: number;
  code: string;
  kind: DiscountKind;
  stripePromotionCodeId: string;
  /** Exactly one of percentOff / amountOffCents is set. */
  percentOff: number | null;
  amountOffCents: number | null;
};

export type DiscountCheck =
  | { ok: true; discount: ValidDiscount }
  | { ok: false; reason: "invalid"; message: string }
  | { ok: false; reason: "sign_in"; message: string }
  | { ok: false; reason: "sale"; message: string };

const invalid: DiscountCheck = { ok: false, reason: "invalid", message: DISCOUNT_INVALID_MESSAGE };

/**
 * An order that uses up this customer's one use of a promo code: it carries the code and is neither
 * fully refunded nor canceled. Canceling within the cancel window refunds the order, which gives the
 * use back. Used here and by the webhook, so both agree. Backed by orders_customer_discount_code_idx.
 */
export function customerUsedCode(customerId: number, codeId: number): SQL | undefined {
  return and(
    eq(orders.customerId, customerId),
    eq(orders.discountCodeId, codeId),
    ne(orders.paymentStatus, "refunded"),
    ne(orders.fulfillmentStatus, "canceled"),
  );
}

/**
 * Looks the code up and says whether this shopper can use it right now.
 *
 * `customerId` is the signed-in customer's id, or null for a guest. Signed-in admins get no special
 * treatment. The code must be on, started, not expired and mirrored to a Stripe promotion code;
 * a single-use code must be unused; a promo code needs a customer who hasn't used it yet and must
 * be under its `maxRedemptions` (counted against recorded orders). With `lines` (the cart), a code
 * that would reach none of them because everything is on sale is refused too.
 */
export async function validateDiscountCode(
  db: Db,
  rawCode: unknown,
  {
    customerId,
    now = new Date(),
    lines,
  }: { customerId: number | null; now?: Date; lines?: readonly DiscountLine[] },
): Promise<DiscountCheck> {
  const code = normalizeDiscountCode(rawCode);
  if (!code) return invalid;

  const [row] = await db
    .select()
    .from(discountCodes)
    .where(sql`lower(${discountCodes.code}) = ${code.toLowerCase()}`);
  if (!row) return invalid;

  if (!row.active || row.deactivatedReason !== null) return invalid;
  if (row.activatesAt && row.activatesAt.getTime() > now.getTime()) return invalid;
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return invalid;
  if (!row.stripePromotionCodeId) return invalid;

  // A welcome code belongs to the one account it was issued to (and, like the other one-time codes, works once in total).
  if (row.kind === "welcome") {
    if (customerId === null) return { ok: false, reason: "sign_in", message: DISCOUNT_SIGN_IN_MESSAGE };
    if (row.issuedToCustomerId !== customerId) return invalid;
  }

  const [{ uses }] = await db
    .select({ uses: count() })
    .from(orders)
    .where(eq(orders.discountCodeId, row.id));
  if (row.kind !== "promo" && uses > 0) return invalid;
  if (row.maxRedemptions !== null && uses >= row.maxRedemptions) return invalid;

  // A guest may use a sitewide sale code (./guest-codes.ts); there is no account to count uses against.
  const guestSaleCode = row.kind === "promo" && customerId === null && isGuestPromoCode(row.code);
  if (row.kind === "promo" && !guestSaleCode) {
    if (customerId === null) return { ok: false, reason: "sign_in", message: DISCOUNT_SIGN_IN_MESSAGE };
    const [used] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(customerUsedCode(customerId, row.id))
      .limit(1);
    if (used) return invalid;
  }

  if (lines && codeReachesNothing(lines, row.kind)) {
    return { ok: false, reason: "sale", message: DISCOUNT_SALE_MESSAGE };
  }

  return {
    ok: true,
    discount: {
      id: row.id,
      code: row.code,
      kind: row.kind,
      stripePromotionCodeId: row.stripePromotionCodeId,
      percentOff: row.percentOff,
      amountOffCents: row.amountOffCents,
    },
  };
}
