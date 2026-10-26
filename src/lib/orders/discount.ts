import "server-only";
import { reportError } from "@/lib/monitoring";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { discountCodes, orders, type Db } from "@/lib/db";
import { sessionPromotionCode } from "./session";

/** Shown to the admin when a single-use code turns up on a second order. */
export const SINGLE_USE_CODE_REUSED_REASON =
  "A single-use code (thank-you or store credit) was already used on an earlier order, but Stripe accepted it again here. This order got the discount twice over. Check the code on the Discount codes page and decide whether to ask the customer to pay the difference. No leftover store credit was issued for this order.";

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
 * for an admin.
 */
export async function recordOrderDiscount(db: Db, orderId: number, rawSession: unknown): Promise<void> {
  try {
    const used = sessionPromotionCode(rawSession);
    if (!used) return;
    const [row] = await db
      .select({ id: discountCodes.id, code: discountCodes.code, kind: discountCodes.kind })
      .from(discountCodes)
      .where(eq(discountCodes.stripePromotionCodeId, used.promotionCodeId));
    const code = row?.code ?? used.code;
    if (!row && !code) return;

    if (row && row.kind !== "promo") {
      await recordSingleUseCode(db, orderId, row.id, row.code);
      return;
    }
    // Only the first recording counts, so a repeated webhook can't change it.
    await db
      .update(orders)
      .set({ discountCodeId: row?.id ?? null, discountCode: code })
      .where(and(eq(orders.id, orderId), isNull(orders.discountCode)));
  } catch (error) {
    reportError(error, { label: `Could not record the discount code for order ${orderId}` });
  }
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
      .where(and(eq(orders.discountCodeId, codeId), ne(orders.id, orderId)))
      .limit(1);

    if (!earlier) {
      await tx.update(orders).set({ discountCodeId: codeId, discountCode: code }).where(eq(orders.id, orderId));
      return;
    }
    console.error(`Single-use discount code ${codeId} was already used on order ${earlier.id}; flagging order ${orderId}`);
    await tx
      .update(orders)
      .set({
        discountCode: code,
        needsAttention: true,
        attentionReason: sql`case when ${orders.attentionReason} is null then ${SINGLE_USE_CODE_REUSED_REASON} else ${orders.attentionReason} || ' ' || ${SINGLE_USE_CODE_REUSED_REASON} end`,
      })
      .where(eq(orders.id, orderId));
  });
}
