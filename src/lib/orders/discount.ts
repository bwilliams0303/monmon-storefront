import "server-only";
import { reportError } from "@/lib/monitoring";
import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { discountCodes, orders, type Db } from "@/lib/db";
import { customerUsedCode } from "@/lib/discounts/validate";
import { sessionOneOffCodeId, sessionPromotionCode } from "./session";

/** Shown to the admin when a single-use code turns up on a second order. */
export const SINGLE_USE_CODE_REUSED_REASON =
  "A single-use code (thank-you or store credit) was already used on an earlier order, but Stripe accepted it again here. This order got the discount twice over. Check the code on the Discount codes page and decide whether to ask the customer to pay the difference. No leftover store credit was issued for this order.";

/** Shown to the admin when one account uses a promo code on a second order. */
export const PROMO_CODE_REUSED_REASON =
  "This customer already used this promo code on an earlier order. Promo codes work once per account, but Stripe accepted it again here, so this order got the discount twice. Check the code on the Discount codes page and decide whether to ask the customer to pay the difference.";

/** Shown to the admin when a promo code turns up on an order that has no account. */
export const PROMO_CODE_WITHOUT_ACCOUNT_REASON =
  "A promo code was used on an order with no customer account. Promo codes need a signed-in customer, so this should not happen; it may have been used through a link or a code made directly in Stripe. Check the code on the Discount codes page.";

/** Adds a sentence to whatever reason the order already has, never replacing it. */
function appendReason(reason: string) {
  return sql`case when ${orders.attentionReason} is null then ${reason} else ${orders.attentionReason} || ' ' || ${reason} end`;
}

/**
 * Remembers which discount code an order used: our row (matched on the Stripe promotion
 * code id) and the code text. Codes made outside the admin, in the Stripe Dashboard, still
 * get the text when Stripe sent it. This never throws: the customer has paid, so a problem
 * here must not stop the order, and the order is simply left without it.
 *
 * Thank-you and store-credit codes are single-use, but that is enforced only by Stripe's
 * max_redemptions. As a second line of defence the code's row is locked while it is recorded, so two
 * webhooks racing on the same code can't both claim it. A second order is NOT linked to the code
 * (so it never earns leftover credit or a store-credit return), keeps the code text, and is flagged
 * for an admin. createOrder may already have linked an order from its checkout's reservation, so
 * only orders whose code was recorded (they have the code text) count as earlier, and a flagged
 * order is unlinked again here. This runs before the leftover credit is issued (orders/process.ts).
 *
 * Promo codes are reusable, but each account may use one only once. The cart and checkout already
 * refuse a second use; here, as a last line of defence, a promo code on a customer's second order
 * (or on an order with no customer) is still recorded, so the admin sees what happened, but the
 * order is flagged.
 */
export async function recordOrderDiscount(db: Db, orderId: number, rawSession: unknown): Promise<void> {
  try {
    // Two ways a code reaches a session: a Stripe promotion code, or (a cart with sale items) a one-off
    // coupon made for it with our code's id in the metadata. Both end at one of our rows.
    const used = sessionPromotionCode(rawSession);
    const oneOffId = used ? null : sessionOneOffCodeId(rawSession);
    if (!used && oneOffId === null) return;
    const [row] = await db
      .select({ id: discountCodes.id, code: discountCodes.code, kind: discountCodes.kind })
      .from(discountCodes)
      .where(
        used
          ? eq(discountCodes.stripePromotionCodeId, used.promotionCodeId)
          : eq(discountCodes.id, oneOffId!),
      );
    const code = row?.code ?? used?.code ?? null;
    if (!row && !code) return;

    if (row && row.kind !== "promo") {
      await recordSingleUseCode(db, orderId, row.id, row.code);
      return;
    }
    if (row) {
      await recordPromoCode(db, orderId, row.id, row.code);
      return;
    }
    // A code made outside our admin: nothing to check it against. Only the first recording counts,
    // so a repeated webhook can't change it.
    await db
      .update(orders)
      .set({ discountCodeId: null, discountCode: code })
      .where(and(eq(orders.id, orderId), isNull(orders.discountCode)));
  } catch (error) {
    reportError(error, { label: `Could not record the discount code for order ${orderId}` });
  }
}

async function recordPromoCode(db: Db, orderId: number, codeId: number, code: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Same lock as the single-use codes: two orders of one customer recorded at once queue here.
    await tx.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.id, codeId)).for("update");

    const [order] = await tx
      .select({ discountCode: orders.discountCode, customerId: orders.customerId })
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order || order.discountCode !== null) return; // already recorded (repeat webhook)

    let reason: string | null = null;
    if (order.customerId === null) {
      reason = PROMO_CODE_WITHOUT_ACCOUNT_REASON;
    } else {
      const [earlier] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(customerUsedCode(order.customerId, codeId), isNotNull(orders.discountCode), ne(orders.id, orderId)))
        .limit(1);
      if (earlier) {
        console.error(`Promo code ${codeId} was already used by customer ${order.customerId} on order ${earlier.id}; flagging order ${orderId}`);
        reason = PROMO_CODE_REUSED_REASON;
      }
    }

    // The code is recorded either way (the discount really was given); a flagged order also gets a reason.
    await tx
      .update(orders)
      .set({
        discountCodeId: codeId,
        discountCode: code,
        ...(reason ? { needsAttention: true, attentionReason: appendReason(reason) } : {}),
      })
      .where(eq(orders.id, orderId));
  });
}

async function recordSingleUseCode(db: Db, orderId: number, codeId: number, code: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Everyone recording this code queues here; the winner commits before the next one looks.
    await tx.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.id, codeId)).for("update");

    const [order] = await tx
      .select({ discountCode: orders.discountCode })
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order || order.discountCode !== null) return; // already recorded (repeat webhook)

    const [earlier] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.discountCodeId, codeId), isNotNull(orders.discountCode), ne(orders.id, orderId)))
      .limit(1);

    if (!earlier) {
      await tx.update(orders).set({ discountCodeId: codeId, discountCode: code }).where(eq(orders.id, orderId));
      return;
    }
    console.error(`Single-use discount code ${codeId} was already used on order ${earlier.id}; flagging order ${orderId}`);
    await tx
      .update(orders)
      .set({
        // createOrder may already have linked this order from its checkout's reservation: unlink it.
        discountCodeId: null,
        discountCode: code,
        needsAttention: true,
        attentionReason: appendReason(SINGLE_USE_CODE_REUSED_REASON),
      })
      .where(eq(orders.id, orderId));
  });
}
