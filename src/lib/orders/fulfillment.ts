import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { orders, type Db } from "@/lib/db";
import type { OrderResult } from "./package";
import { FULFILLMENT_STATUSES, canTransitionFulfillment, type FulfillmentStatus } from "./status";

const schema = z.object({
  orderIds: z.array(z.number().int().positive()).min(1).max(500),
  to: z.enum(FULFILLMENT_STATUSES),
});

/**
 * Admin fulfillment change for one or many orders, following
 * `canTransitionFulfillment`. Returns one result per distinct id, in the order given.
 *
 * `shipped` here means "shipped without a label" (pickup / hand delivery): it sets
 * `shipped_at` and sends no email. Buying a label sets `shipped` through `buyLabel`.
 * Moving a shipped order back to `unfulfilled` clears `shipped_at`.
 * Each update is guarded on the statuses that were checked, so a concurrent change
 * makes that order fail instead of being overwritten.
 */
export async function setFulfillmentStatus(
  db: Db,
  orderIds: number[],
  to: FulfillmentStatus,
): Promise<OrderResult[]> {
  const parsed = schema.safeParse({ orderIds, to });
  if (!parsed.success) throw new Error("setFulfillmentStatus: invalid order ids or status.");
  const ids = [...new Set(parsed.data.orderIds)];

  const rows = await db.select().from(orders).where(inArray(orders.id, ids));
  const byId = new Map(rows.map((row) => [row.id, row]));

  const results: OrderResult[] = [];
  for (const orderId of ids) {
    const order = byId.get(orderId);
    if (!order) {
      results.push({ orderId, ok: false, error: "That order could not be found." });
      continue;
    }
    const check = canTransitionFulfillment(order, to);
    if (!check.ok) {
      results.push({ orderId, ok: false, error: check.reason });
      continue;
    }
    const updated = await db
      .update(orders)
      .set({
        fulfillmentStatus: to,
        ...(to === "shipped" ? { shippedAt: new Date() } : {}),
        ...(order.fulfillmentStatus === "shipped" ? { shippedAt: null } : {}),
      })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.fulfillmentStatus, order.fulfillmentStatus),
          eq(orders.paymentStatus, order.paymentStatus),
          order.shippoTransactionId === null
            ? isNull(orders.shippoTransactionId)
            : eq(orders.shippoTransactionId, order.shippoTransactionId),
        ),
      )
      .returning({ id: orders.id });
    results.push(
      updated.length > 0
        ? { orderId, ok: true }
        : {
            orderId,
            ok: false,
            error: "This order changed while you were working. Refresh and try again.",
          },
    );
  }
  return results;
}
