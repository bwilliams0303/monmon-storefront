import "server-only";
import { and, asc, eq, gt, inArray, isNotNull, sql, sum } from "drizzle-orm";
import { legitimateFreeUnitIndex } from "@/lib/cart/free-bandana";
import { getVariantRoles } from "@/lib/cart/free-bandana-data";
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

/** Prefix of `orders.attention_reason` when what Stripe charged does not match our records. */
export const PRICE_CHECK_REASON_PREFIX = "Price check";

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
 * 4. Cross-check what Stripe charged against our own records: each unit price
 *    against the variant's price in the database, and the variants and
 *    quantities against the holds checkout took for this session. A mismatch
 *    still records the order (the customer has paid) but flags it for an admin.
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
        shippingService: draft.shippingService,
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
      .select({
        id: variants.id,
        sku: variants.sku,
        stock: variants.stock,
        priceCents: variants.priceCents,
      })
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
        discountApplies: line.discountApplies,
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

    const mismatches = await findChargeMismatches(tx, draft, byId, wanted);
    if (mismatches.length > 0) {
      await tx
        .update(orders)
        .set({
          needsAttention: true,
          attentionReason: `${PRICE_CHECK_REASON_PREFIX}: what Stripe charged does not match the store's records (${mismatches.join("; ")}). Check the payment in Stripe before shipping. A price edited while the customer was checking out also causes this.`,
        })
        .where(eq(orders.id, orderId));
    }

    for (const [variantId, quantity] of wanted) {
      await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${quantity}` })
        .where(eq(variants.id, variantId));
    }
    // The discount code this checkout reserved becomes the order's real use, in the same transaction
    // that frees the reservation, so there is no moment when neither holds it. The webhook's
    // recordOrderDiscount still adds the code text and checks it as a backstop.
    const [reserved] = await tx
      .select({ codeId: stockHolds.discountCodeId })
      .from(stockHolds)
      .where(
        and(
          eq(stockHolds.stripeCheckoutSessionId, draft.sessionId),
          isNotNull(stockHolds.discountCodeId),
        ),
      )
      .limit(1);
    if (reserved?.codeId && draft.discountCents > 0) {
      await tx.update(orders).set({ discountCodeId: reserved.codeId }).where(eq(orders.id, orderId));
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

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Differences between the paid session and our records: unit prices that are not
 * the variant's database price, and variants or quantities that differ from the
 * holds stamped with this session. Empty when everything matches.
 *
 * The one allowed exception to the price rule is the free bandana: exactly one $0 unit of a bandana
 * when the charged lines hold two paid sets (rules in cart/free-bandana.ts, run here again on what
 * Stripe actually charged). A $0 line on anything else, a second free unit, or a free unit without
 * two sets is a price mismatch like any other.
 */
async function findChargeMismatches(
  tx: Tx,
  draft: OrderDraft,
  variantsById: ReadonlyMap<number, { priceCents: number }>,
  wanted: ReadonlyMap<number, number>,
): Promise<string[]> {
  const mismatches: string[] = [];
  const roles = await getVariantRoles(
    draft.lines.map((line) => line.variantId),
    tx,
  );
  const freeIndex = legitimateFreeUnitIndex(
    draft.lines.map((line) => ({
      role: roles.get(line.variantId) ?? "other",
      unitPriceCents: line.unitPriceCents,
      quantity: line.quantity,
    })),
  );
  for (const [index, line] of draft.lines.entries()) {
    if (index === freeIndex) continue;
    const price = variantsById.get(line.variantId)?.priceCents;
    if (price !== undefined && price !== line.unitPriceCents) {
      mismatches.push(
        `variant ${line.variantId} charged ${line.unitPriceCents} cents, price is ${price} cents`,
      );
    }
  }

  // Any status: the expiry job may have released them, and a retry finds them converted.
  const heldRows = await tx
    .select({
      variantId: stockHolds.variantId,
      held: sum(stockHolds.quantity).mapWith(Number),
    })
    .from(stockHolds)
    .where(eq(stockHolds.stripeCheckoutSessionId, draft.sessionId))
    .groupBy(stockHolds.variantId);
  const held = new Map(heldRows.map((row) => [row.variantId, row.held ?? 0]));
  for (const variantId of new Set([...wanted.keys(), ...held.keys()])) {
    const charged = wanted.get(variantId) ?? 0;
    const reserved = held.get(variantId) ?? 0;
    if (charged !== reserved) {
      mismatches.push(`variant ${variantId} charged x${charged}, held x${reserved}`);
    }
  }
  return mismatches;
}
