import "server-only";
import { reportError } from "@/lib/monitoring";
import { and, eq, isNull } from "drizzle-orm";
import type Stripe from "stripe";
import { orders, type Db, type Order } from "@/lib/db";
import { issueThankYouCode, type IssuedCode, type OneTimeStripe } from "@/lib/discounts/one-time";
import type { SendEmail } from "@/lib/email";
import { orderApologyEmail, orderConfirmationEmail } from "@/lib/email/templates";
import { OVERSOLD_REASON_PREFIX } from "./create";
import { cancelDeadline } from "./cancel-window";
import { getReturnedCredit, returnStoreCredit } from "./store-credit-return";
import { getOrderView } from "./view";

/** The slice of the Stripe client order handling uses (easy to fake in tests). */
export type OrdersStripe = {
  checkout: {
    sessions: Pick<Stripe.Checkout.SessionResource, "retrieve" | "listLineItems">;
  };
  refunds: Pick<Stripe.RefundResource, "create">;
} & OneTimeStripe;

export type FinalizeDeps = { db: Db; stripe: OrdersStripe; sendEmail: SendEmail };

/**
 * Work that happens after the order transaction has committed: the automatic
 * refund for an oversold order, then the one customer email (with the order's
 * thank-you code, which never blocks the email). It is safe to run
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

  // An oversold order was refunded in full, so any store credit it spent comes back as a new
  // code (once per order, whatever the retries). Never throws; the apology email names the code.
  if (oversold) await returnStoreCredit(deps, orderId);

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
    if (oversold) {
      const returnedCredit = await getReturnedCredit(db, view.order);
      await deps.sendEmail(orderApologyEmail({ order, items, returnedCredit }));
      return;
    }
    const thankYouCode = await issueCodeForEmail(order, deps);
    await deps.sendEmail(orderConfirmationEmail({ order, items, thankYouCode }));
  } catch (error) {
    // Un-claim so the retry sends it; the order is already safely stored.
    await db
      .update(orders)
      .set({ confirmationEmailSentAt: null })
      .where(eq(orders.id, orderId));
    throw error;
  }
}

/**
 * The order's thank-you code, switched off until the customer's cancel window has passed.
 * Null when the offer is off or when issuing failed: the confirmation email is never held
 * back or failed because of its code (a retry of the webhook does not retry the code once
 * the email is out, so an order without a code is an accepted, logged outcome).
 */
async function issueCodeForEmail(
  order: Pick<Order, "id" | "createdAt">,
  deps: FinalizeDeps,
): Promise<IssuedCode | null> {
  try {
    return await issueThankYouCode(
      { db: deps.db, stripe: deps.stripe },
      { orderId: order.id, activatesAt: cancelDeadline(order.createdAt) },
    );
  } catch (error) {
    reportError(error, { label: `Could not issue the thank-you code for order ${order.id}; sending the email without it` });
    return null;
  }
}
