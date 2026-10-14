import "server-only";
import { and, desc, eq, gt, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { discountCodes, orders, type Db } from "@/lib/db";

export type StoreCreditCode = {
  code: string;
  amountCents: number;
  /** The order the credit came from: the returned order, or the order that left some credit unused. */
  orderId: number;
  createdAt: Date;
};

/**
 * The store-credit codes a customer can still spend: active, not switched off, not expired, and not
 * yet used on an order. A code belongs to the customer whose order it was issued for, and only to
 * them (guest orders have no customer). Newest first.
 */
export async function listCustomerStoreCredit(db: Db, customerId: number): Promise<StoreCreditCode[]> {
  const rows = await db
    .select({
      code: discountCodes.code,
      amountCents: discountCodes.amountOffCents,
      orderId: orders.id,
      createdAt: discountCodes.createdAt,
    })
    .from(discountCodes)
    .innerJoin(orders, eq(orders.id, discountCodes.sourceOrderId))
    .where(
      and(
        eq(orders.customerId, customerId),
        eq(discountCodes.kind, "store_credit"),
        eq(discountCodes.active, true),
        isNull(discountCodes.deactivatedReason),
        or(isNull(discountCodes.expiresAt), gt(discountCodes.expiresAt, sql`now()`)),
        or(isNull(discountCodes.activatesAt), lte(discountCodes.activatesAt, sql`now()`)),
        // Spent once an order records it (the webhook does that when the customer checks out with it).
        notExists(
          db
            .select({ one: sql`1` })
            .from(orders)
            .where(eq(orders.discountCodeId, discountCodes.id)),
        ),
      ),
    )
    .orderBy(desc(discountCodes.createdAt), desc(discountCodes.id));
  return rows.flatMap((row) => (row.amountCents === null ? [] : [{ ...row, amountCents: row.amountCents }]));
}
