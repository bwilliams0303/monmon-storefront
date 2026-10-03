import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type Stripe from "stripe";
import { releaseHoldsBySession } from "@/lib/checkout/holds";
import { orders, type Db } from "@/lib/db";
import { processCheckoutSession } from "./process";
import type { FinalizeDeps } from "./finalize";

/**
 * Verifies the `Stripe-Signature` header against the raw request body.
 * Throws if the header is missing or does not match.
 */
export function verifyStripeEvent(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  stripe: Pick<Stripe, "webhooks">,
): Stripe.Event {
  if (!signatureHeader) throw new Error("Missing Stripe-Signature header");
  return stripe.webhooks.constructEvent(rawBody, signatureHeader, secret);
}

/**
 * Sets the order status from a refund on its charge: fully refunded or partly.
 * Stock is deliberately NOT restored (a refund is not a return; admin decides).
 * Never moves an order backwards (a late event must not undo `refunded`).
 */
async function applyChargeRefund(charge: Stripe.Charge, db: Db): Promise<void> {
  const paymentIntentId =
    typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!paymentIntentId || charge.amount_refunded <= 0) return;

  const status = charge.amount_refunded >= charge.amount ? "refunded" : "partially_refunded";
  // Only move forward: partial may follow paid/shipped, full may also follow partial.
  const from =
    status === "refunded"
      ? (["paid", "shipped", "partially_refunded"] as const)
      : (["paid", "shipped", "partially_refunded"] as const).slice(0, 2);
  await db
    .update(orders)
    .set({ status })
    .where(
      and(eq(orders.stripePaymentIntentId, paymentIntentId), inArray(orders.status, [...from])),
    );
}

export type WebhookDeps = FinalizeDeps;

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
      await applyChargeRefund(event.data.object, deps.db);
      return;
    default:
      return;
  }
}
