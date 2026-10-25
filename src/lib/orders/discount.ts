import "server-only";
import { reportError } from "@/lib/monitoring";
import { and, eq, isNull } from "drizzle-orm";
import { discountCodes, orders, type Db } from "@/lib/db";
import { sessionPromotionCode } from "./session";

/**
 * Remembers which discount code an order used: our row (matched on the Stripe promotion
 * code id) and the code text. Codes made outside the admin, in the Stripe Dashboard, still
 * get the text when Stripe sent it. This never throws: the customer has paid, so a problem
 * here must not stop the order, and the order is simply left without it.
 */
export async function recordOrderDiscount(db: Db, orderId: number, rawSession: unknown): Promise<void> {
  try {
    const used = sessionPromotionCode(rawSession);
    if (!used) return;
    const [row] = await db
      .select({ id: discountCodes.id, code: discountCodes.code })
      .from(discountCodes)
      .where(eq(discountCodes.stripePromotionCodeId, used.promotionCodeId));
    const code = row?.code ?? used.code;
    if (!row && !code) return;
    // Only the first recording counts, so a repeated webhook can't change it.
    await db
      .update(orders)
      .set({ discountCodeId: row?.id ?? null, discountCode: code })
      .where(and(eq(orders.id, orderId), isNull(orders.discountCode)));
  } catch (error) {
    reportError(error, { label: `Could not record the discount code for order ${orderId}` });
  }
}
