import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type Stripe from "stripe";
import { releaseHoldsBySession } from "@/lib/checkout/hold-release";
import { orders } from "@/lib/db";
import { deactivateUnusedCodesForOrder } from "@/lib/discounts/one-time";
import type { AppStage } from "@/lib/stage";
import { CODE_OFF_REASON_REFUNDED, completeCancel } from "./cancel";
import { processCheckoutSession } from "./process";
import type { FinalizeDeps } from "./finalize";

/** How old a signed event may be (Stripe's default), so a captured request cannot be replayed later. */
export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Verifies the `Stripe-Signature` header against the raw request body, then
 * checks the event's mode: production only accepts live events and every other
 * stage only test events. Production on test keys (`paymentsTestMode`, see src/lib/stage.ts)
 * accepts test events only. Throws if anything does not match.
 */
export function verifyStripeEvent(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  stripe: Pick<Stripe, "webhooks">,
  stage: AppStage,
  paymentsTestMode = false,
): Stripe.Event {
  if (!signatureHeader) throw new Error("Missing Stripe-Signature header");
  const event = stripe.webhooks.constructEvent(
    rawBody,
    signatureHeader,
    secret,
    STRIPE_SIGNATURE_TOLERANCE_SECONDS,
  );
  const wantLive = stage === "production" && !paymentsTestMode;
  if (event.livemode !== wantLive) {
    throw new Error(
      `${event.livemode ? "Live" : "Test"} mode event ${event.id} sent to the ${stage} stage`,
    );
  }
  return event;
}

/**
 * Sets the order's payment status from a refund on its charge: fully refunded or partly.
 * The fulfillment status is deliberately left alone (a shipped order that is
 * refunded stays shipped), and stock is NOT restored (a refund is not a return).
 * Never moves a payment status backwards (a late event must not undo `refunded`).
 *
 * Then, for a FULL refund (the payment status is saved first, so nothing below can lose it):
 * - an order the customer is canceling (it has a cancel claim) is finished here, in case the
 *   process that made the refund died before it could: fulfillment `canceled`, items back in
 *   stock, thank-you code off, cancellation email;
 * - any other fully refunded order (for example one refunded in the Stripe Dashboard) has its
 *   unused thank-you code switched off.
 * Both are idempotent. If one fails this throws, so the webhook answers 5xx and Stripe retries.
 * That is why the follow-up runs on every full-refund event, not only the one that changed the status.
 */
async function applyChargeRefund(charge: Stripe.Charge, deps: WebhookDeps): Promise<void> {
  const { db } = deps;
  const paymentIntentId =
    typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!paymentIntentId || charge.amount_refunded <= 0) return;

  const status = charge.amount_refunded >= charge.amount ? "refunded" : "partially_refunded";
  // Only move forward: partial may follow paid, full may also follow partial.
  const from = status === "refunded" ? (["paid", "partially_refunded"] as const) : (["paid"] as const);
  await db
    .update(orders)
    .set({ paymentStatus: status })
    .where(
      and(
        eq(orders.stripePaymentIntentId, paymentIntentId),
        inArray(orders.paymentStatus, [...from]),
      ),
    );

  if (status !== "refunded") return;
  const [order] = await db
    .select({ id: orders.id, cancelClaimedAt: orders.cancelClaimedAt })
    .from(orders)
    .where(eq(orders.stripePaymentIntentId, paymentIntentId));
  if (!order) return;

  if (order.cancelClaimedAt) {
    await completeCancel(order.id, deps);
    return;
  }
  const result = await deactivateUnusedCodesForOrder(deps, order.id, CODE_OFF_REASON_REFUNDED);
  if (result.failed > 0) {
    throw new Error(`${result.failed} discount code(s) for order ${order.id} could not be switched off`);
  }
}

export type WebhookDeps = FinalizeDeps & { stage: AppStage };

/** Routes one verified Stripe event to its handler. Unhandled types are ignored. */
export async function handleStripeEvent(event: Stripe.Event, deps: WebhookDeps): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await processCheckoutSession(event.data.object.id, deps);
      return;
    case "checkout.session.expired":
      await releaseHoldsBySession(event.data.object.id, deps.db);
      return;
    case "charge.refunded":
      await applyChargeRefund(event.data.object, deps);
      return;
    default:
      return;
  }
}
