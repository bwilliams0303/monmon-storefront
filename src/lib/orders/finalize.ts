import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type Stripe from "stripe";
import { orders, type Db } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { orderApologyEmail, orderConfirmationEmail } from "@/lib/email/templates";
import { OVERSOLD_REASON_PREFIX } from "./create";
import { getOrderView } from "./view";

/** The slice of the Stripe client order handling uses (easy to fake in tests). */
export type OrdersStripe = {
  checkout: {
    sessions: Pick<Stripe.Checkout.SessionResource, "retrieve" | "listLineItems">;
  };
  refunds: Pick<Stripe.RefundResource, "create">;
};

export type FinalizeDeps = { db: Db; stripe: OrdersStripe; sendEmail: SendEmail };

/**
 * Work that happens after the order transaction has committed: the automatic
 * refund for an oversold order, then the one customer email. It is safe to run
 * any number of times, concurrently, for the same order: the refund carries a
 * Stripe idempotency key and the email is claimed with an atomic UPDATE.
 * Failures throw so the webhook answers 5xx and Stripe retries; the order itself
 * is already saved.
 */
export async function finalizeOrder(orderId: number, deps: FinalizeDeps): Promise<void> {
  const { db } = deps;
  let [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw new Error(`Order ${orderId} not found`);

  const oversold =
    order.needsAttention && order.attentionReason?.startsWith(OVERSOLD_REASON_PREFIX);

  if (oversold && !order.stripeRefundId) {
    if (!order.stripePaymentIntentId) {
      throw new Error(`Oversold order ${orderId} has no payment intent to refund`);
    }
    let refundId: string;
    try {
      const refund = await deps.stripe.refunds.create(
        {
          payment_intent: order.stripePaymentIntentId,
          metadata: { orderId: String(orderId), reason: "oversold" },
        },
        { idempotencyKey: `oversold-refund-${order.stripeCheckoutSessionId}` },
      );
      refundId = refund.id;
    } catch (error) {
      // Idempotency keys expire after a day; a late retry finds the refund already made.
      if ((error as { code?: string }).code !== "charge_already_refunded") throw error;
      refundId = "already_refunded";
    }
    await db.update(orders).set({ stripeRefundId: refundId }).where(eq(orders.id, orderId));
    order = { ...order, stripeRefundId: refundId };
  }

  if (order.confirmationEmailSentAt) return;
  // Claim the email: only one concurrent caller gets the row back.
  const claimed = await db
    .update(orders)
    .set({ confirmationEmailSentAt: new Date() })
    .where(and(eq(orders.id, orderId), isNull(orders.confirmationEmailSentAt)))
    .returning({ id: orders.id });
  if (claimed.length === 0) return;

  try {
    const view = await getOrderView(db, orderId);
    if (!view) throw new Error(`Order ${orderId} not found`);
    const { items } = view;
    await deps.sendEmail(
      oversold ? orderApologyEmail({ order, items }) : orderConfirmationEmail({ order, items }),
    );
  } catch (error) {
    // Un-claim so the retry sends it; the order is already safely stored.
    await db
      .update(orders)
      .set({ confirmationEmailSentAt: null })
      .where(eq(orders.id, orderId));
    throw error;
  }
}
