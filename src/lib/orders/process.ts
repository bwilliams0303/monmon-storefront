import "server-only";
import type { AppStage } from "@/lib/stage";
import type { OneTimeStripe } from "@/lib/discounts/one-time";
import { createOrder, type CreateOrderResult } from "./create";
import { recordOrderDiscount } from "./discount";
import { finalizeOrder, type FinalizeDeps } from "./finalize";
import { issueLeftoverCredit } from "./leftover";
import { buildOrderDraft, inspectSession } from "./session";

export type ProcessResult =
  | { outcome: "unpaid" | "ignored" }
  | (CreateOrderResult & { orderId: number });

/**
 * Turns a completed Checkout Session into an order (idempotently) and then
 * finishes it (refund if oversold, customer email). Safe to run again for the
 * same session: a repeat only completes whatever the first run left undone.
 */
export async function processCheckoutSession(
  sessionId: string,
  deps: FinalizeDeps & { stage: AppStage; creditStripe?: OneTimeStripe },
): Promise<ProcessResult> {
  const session = await deps.stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["shipping_cost.shipping_rate", "discounts.promotion_code"],
  });
  const info = inspectSession(session, deps.stage);
  if (!info.ours) {
    console.warn(`Ignoring checkout session ${sessionId}: not created by this store (${deps.stage})`);
    return { outcome: "ignored" };
  }
  if (!info.paid) {
    // Card payments are immediate, so this is unexpected. async_payment_succeeded
    // will bring it back through here if it does get paid.
    console.warn(`Checkout session ${sessionId} is not paid (${session.payment_status}); no order created`);
    return { outcome: "unpaid" };
  }

  const lineItems = await deps.stripe.checkout.sessions.listLineItems(sessionId, {
    limit: 100,
    expand: ["data.price.product"],
  });
  if (lineItems.has_more) {
    throw new Error(`Checkout session ${sessionId} has more than 100 line items`);
  }

  const result = await createOrder(buildOrderDraft(session, lineItems.data), deps.db);
  await recordOrderDiscount(deps.db, result.orderId, session);
  // Never throws. The webhook passes the full Stripe client (typed narrowly as OrdersStripe), which
  // has the coupon and promotion code calls; tests pass `creditStripe`.
  await issueLeftoverCredit(
    {
      db: deps.db,
      stripe: deps.creditStripe ?? (deps.stripe as unknown as OneTimeStripe),
      sendEmail: deps.sendEmail,
    },
    result.orderId,
  );
  await finalizeOrder(result.orderId, deps);
  return result;
}
