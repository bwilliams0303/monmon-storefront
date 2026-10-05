import "server-only";
import { and, asc, eq, gt, inArray, sql, sum } from "drizzle-orm";
import {
  customers,
  orderItems,
  orders,
  stockHolds,
  variants,
  type Db,
} from "@/lib/db";
import type { OrderDraft } from "./session";

/** Prefix of `orders.attention_reason` for automatically refunded oversold orders. */
export const OVERSOLD_REASON_PREFIX = "Oversold";

export type CreateOrderResult = {
  orderId: number;
  /** created: stock decremented; oversold: recorded as refunded and canceled, stock untouched; duplicate: already existed. */
  outcome: "created" | "oversold" | "duplicate";
};

/**
 * Records a paid Checkout Session as an order, in ONE transaction:
 *
 * 1. Insert the order; the unique session id makes a repeat delivery a no-op
 *    (a concurrent duplicate waits on the unique index, then sees the conflict).
 * 2. Lock the variant rows `FOR UPDATE` in ascending id order (same order as
 *    checkout, so no deadlocks).
 * 3. Every line must fit: on-hand stock minus other sessions' live holds. This
 *    session's own holds are ignored, so it works whether they are still active,
 *    were released by the expiry job, or lapsed. If all lines fit, decrement
 *    stock and mark the holds converted. If any line does not fit the order is
 *    recorded as oversold (nothing is decremented) and the caller refunds it.
 */
export async function createOrder(draft: OrderDraft, db: Db): Promise<CreateOrderResult> {
  return db.transaction(async (tx) => {
    // The metadata is ours (set when the session was created), but never trust it blindly:
    // an id that is not a real customer is ignored so the order is still recorded as a guest order.
    let customerId: number | null = null;
    if (draft.customerId !== null) {
      const [customer] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.id, draft.customerId));
      customerId = customer?.id ?? null;
    }

    const [inserted] = await tx
      .insert(orders)
      .values({
        stripeCheckoutSessionId: draft.sessionId,
        customerId,
        stripePaymentIntentId: draft.paymentIntentId,
        email: draft.email,
        customerName: draft.customerName,
        paymentStatus: "paid",
        fulfillmentStatus: "unfulfilled",
        subtotalCents: draft.subtotalCents,
        discountCents: draft.discountCents,
        shippingCents: draft.shippingCents,
        taxCents: draft.taxCents,
        totalCents: draft.totalCents,
        currency: draft.currency,
        shippingAddress: draft.shippingAddress,
        shippingRateName: draft.shippingRateName,
      })
      .onConflictDoNothing({ target: orders.stripeCheckoutSessionId })
      .returning({ id: orders.id });

    if (!inserted) {
      const [existing] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.stripeCheckoutSessionId, draft.sessionId));
      return { orderId: existing.id, outcome: "duplicate" as const };
    }
    const orderId = inserted.id;

    const ids = [...new Set(draft.lines.map((line) => line.variantId))].sort((a, b) => a - b);
    const locked = await tx
      .select({ id: variants.id, sku: variants.sku, stock: variants.stock })
      .from(variants)
      .where(inArray(variants.id, ids))
      .orderBy(asc(variants.id))
      .for("update");
    const byId = new Map(locked.map((row) => [row.id, row]));

    // Live holds belonging to other sessions.
    const heldRows = await tx
      .select({
        variantId: stockHolds.variantId,
        held: sum(stockHolds.quantity).mapWith(Number),
      })
      .from(stockHolds)
      .where(
        and(
          inArray(stockHolds.variantId, ids),
          eq(stockHolds.status, "active"),
          gt(stockHolds.expiresAt, sql`now()`),
          sql`${stockHolds.stripeCheckoutSessionId} IS DISTINCT FROM ${draft.sessionId}`,
        ),
      )
      .groupBy(stockHolds.variantId);
    const heldByOthers = new Map(heldRows.map((row) => [row.variantId, row.held ?? 0]));

    const wanted = new Map<number, number>();
    for (const line of draft.lines) {
      wanted.set(line.variantId, (wanted.get(line.variantId) ?? 0) + line.quantity);
    }
    const short: number[] = [];
    for (const [variantId, quantity] of wanted) {
      const row = byId.get(variantId);
      const available = row ? row.stock - (heldByOthers.get(variantId) ?? 0) : 0;
      if (available < quantity) short.push(variantId);
    }

    await tx.insert(orderItems).values(
      draft.lines.map((line) => ({
        orderId,
        variantId: byId.has(line.variantId) ? line.variantId : null,
        productName: line.productName,
        variantLabel: line.variantLabel,
        sku: byId.get(line.variantId)?.sku ?? "unknown",
        unitPriceCents: line.unitPriceCents,
        quantity: line.quantity,
      })),
    );

    if (short.length > 0) {
      await tx
        .update(orders)
        .set({
          // Fully refunded automatically, so there is nothing to ship.
          paymentStatus: "refunded",
          fulfillmentStatus: "canceled",
          needsAttention: true,
          attentionReason: `${OVERSOLD_REASON_PREFIX}: payment completed but variant ${short.join(", ")} was out of stock. The full order is refunded automatically.`,
        })
        .where(eq(orders.id, orderId));
      // Our holds can no longer be converted; free any that are still active.
      await tx
        .update(stockHolds)
        .set({ status: "released" })
        .where(
          and(
            eq(stockHolds.stripeCheckoutSessionId, draft.sessionId),
            eq(stockHolds.status, "active"),
          ),
        );
      return { orderId, outcome: "oversold" as const };
    }

    for (const [variantId, quantity] of wanted) {
      await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${quantity}` })
        .where(eq(variants.id, variantId));
    }
    await tx
      .update(stockHolds)
      .set({ status: "converted" })
      .where(
        and(
          eq(stockHolds.stripeCheckoutSessionId, draft.sessionId),
          inArray(stockHolds.status, ["active", "released"]),
        ),
      );
    return { orderId, outcome: "created" as const };
  });
}
