import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { orders, type Db } from "@/lib/db";
import type { OrderResult } from "@/lib/orders/package";
import { buyLabel, type LabelDeps, type LabelResult } from "@/lib/shipping/buy-label";
import { buyOneLabelSchema } from "./schemas";

/**
 * Clears the needs-attention flag on each order (the reason stays as a record).
 * One result per distinct id, in the order given; an order that was not flagged or
 * does not exist is reported, not an error.
 */
export async function resolveAttention(db: Db, orderIds: number[]): Promise<OrderResult[]> {
  const ids = [...new Set(orderIds)];
  const cleared = await db
    .update(orders)
    .set({ needsAttention: false })
    .where(and(inArray(orders.id, ids), eq(orders.needsAttention, true)))
    .returning({ id: orders.id });
  const clearedIds = new Set(cleared.map((row) => row.id));

  const rest = ids.filter((id) => !clearedIds.has(id));
  const found = rest.length
    ? await db.select({ id: orders.id }).from(orders).where(inArray(orders.id, rest))
    : [];
  const foundIds = new Set(found.map((row) => row.id));

  return ids.map((orderId): OrderResult => {
    if (clearedIds.has(orderId)) return { orderId, ok: true };
    return {
      orderId,
      ok: false,
      error: foundIds.has(orderId) ? "This order was not flagged." : "That order could not be found.",
    };
  });
}

/**
 * Buys the label for ONE order using the package saved on it (else the recommended
 * one) and its scale weight (else the calculated weight). Always goes through `buyLabel`, which is idempotent and refuses orders
 * that are on hold, shipped, canceled or refunded, so no order can get two labels
 * even if this is called twice at once. Bulk buying calls this once per order.
 */
export async function buyOneLabel(orderId: unknown, deps: LabelDeps): Promise<LabelResult> {
  const parsed = buyOneLabelSchema.safeParse({ orderId });
  if (!parsed.success) return { ok: false, error: "That order could not be found." };
  return buyLabel(parsed.data.orderId, null, deps);
}
