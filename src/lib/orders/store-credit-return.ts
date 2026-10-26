import "server-only";
import { reportError } from "@/lib/monitoring";
import { eq, sql } from "drizzle-orm";
import { discountCodes, orders, type Db, type Order } from "@/lib/db";
import { createOneTimeCode, type OneTimeStripe } from "@/lib/discounts/one-time";

// A customer who paid partly with a store-credit code and then gets a full refund (their own
// cancel, or the automatic refund of an oversold order) is refunded only what they paid by
// card. The credit they spent would be lost, so they get it back as a NEW store-credit code.

export type ReturnedCredit = { code: string; amountCents: number };

/** The returned credit for an order, as the cancellation and apology emails show it. Null when none was returned. */
export async function getReturnedCredit(
  db: Db,
  order: Pick<Order, "storeCreditReturnCodeId">,
): Promise<ReturnedCredit | null> {
  if (order.storeCreditReturnCodeId === null) return null;
  const [row] = await db
    .select({ code: discountCodes.code, amountOffCents: discountCodes.amountOffCents })
    .from(discountCodes)
    .where(eq(discountCodes.id, order.storeCreditReturnCodeId));
  return row ? { code: row.code, amountCents: row.amountOffCents ?? 0 } : null;
}

/**
 * Gives the order's spent store credit back as one new store-credit code. Does nothing for an
 * order that used no store-credit code (a promo or thank-you code is not credit). Exactly one
 * code per order: the order row is locked while the code is made and its id is saved on the
 * order, so concurrent calls queue up and a retry finds the saved id.
 *
 * NEVER throws, so it can never block a refund or an email. On failure it is logged and the order
 * is flagged for attention so an admin can issue the credit by hand. Returns the credit, or null.
 */
export async function returnStoreCredit(
  deps: { db: Db; stripe: OneTimeStripe },
  orderId: number,
): Promise<ReturnedCredit | null> {
  const { db, stripe } = deps;
  try {
    return await db.transaction(async (tx) => {
      // "no key update", not "update": the new code row points back at this order (source_order_id),
      // and inserting it takes a key-share lock on the order that a plain FOR UPDATE would block forever.
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("no key update");
      if (!order) return null;
      if (order.storeCreditReturnCodeId !== null) return getReturnedCredit(tx as unknown as Db, order);
      if (order.discountCodeId === null || order.discountCents <= 0) return null;

      const [used] = await tx
        .select({ kind: discountCodes.kind })
        .from(discountCodes)
        .where(eq(discountCodes.id, order.discountCodeId));
      if (used?.kind !== "store_credit") return null;

      // The code is made with the pool, not this transaction, so a rolled-back transaction cannot
      // undo it; the saved id below is what makes a retry find it instead of making another.
      const issued = await createOneTimeCode(
        { db, stripe },
        { kind: "store_credit", amountOffCents: order.discountCents, sourceOrderId: orderId },
      );
      await tx.update(orders).set({ storeCreditReturnCodeId: issued.id }).where(eq(orders.id, orderId));
      return { code: issued.code, amountCents: order.discountCents };
    });
  } catch (error) {
    reportError(error, { label: `Could not return the store credit used on order ${orderId}` });
    await flagForAttention(db, orderId);
    return null;
  }
}

async function flagForAttention(db: Db, orderId: number) {
  const note =
    "Store credit: this order was refunded, but the store credit used on it could not be returned as a new code. Issue a replacement code by hand.";
  await db
    .update(orders)
    .set({
      needsAttention: true,
      attentionReason: sql`case when ${orders.attentionReason} is null or ${orders.attentionReason} = '' then ${note} else ${orders.attentionReason} || ' ' || ${note} end`,
    })
    .where(eq(orders.id, orderId))
    .catch((error) => reportError(error, { label: `Could not flag order ${orderId} for attention` }));
}
