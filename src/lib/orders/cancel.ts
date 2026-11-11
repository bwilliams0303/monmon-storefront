import "server-only";
import { reportError } from "@/lib/monitoring";
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { formatPrice } from "@/lib/catalog/format";
import { orderItems, orders, variants, type Db, type Order } from "@/lib/db";
import { deactivateUnusedCodesForOrder, type OneTimeStripe } from "@/lib/discounts/one-time";
import type { SendEmail } from "@/lib/email";
import { orderCanceledEmail } from "@/lib/email/templates";
import { STORE_CONFIG } from "@/lib/store-config";
import { cancelDeadline, cancelWindowPassedText } from "./cancel-window";
import { OVERSOLD_REASON_PREFIX } from "./create";
import type { OrdersStripe } from "./finalize";
import { getReturnedCredit, returnStoreCredit } from "./store-credit-return";
import { OPEN_FULFILLMENT_STATUSES } from "./status";
import { getOrderView } from "./view";

// A customer can cancel their own order for a full refund inside the cancel window
// (STORE_CONFIG.cancelWindowMinutes after ordering). Everything below decides "inside the
// window" with the DATABASE clock (now()), never the server's, and every decision is one
// conditional UPDATE so that double clicks, two browsers and a racing label purchase cannot
// both win.

export type CancelDeps = {
  db: Db;
  stripe: Pick<OrdersStripe, "refunds"> & OneTimeStripe;
  sendEmail: SendEmail;
};

export type CancelResult = { ok: true; message: string } | { ok: false; error: string };

/** A claim older than this belongs to a request that died before it refunded anything. */
const CLAIM_TIMEOUT_MINUTES = 5;

/** Reason saved on the order's thank-you code when the customer cancels. */
export const CODE_OFF_REASON_CANCELED = "Order canceled";
/** Reason saved on the thank-you code when the order is fully refunded any other way. */
export const CODE_OFF_REASON_REFUNDED = "Order refunded";

const fail = (error: string): CancelResult => ({ ok: false, error });

// ---- SQL pieces (also used by the label purchase and the admin list) ----

const windowStart = () => sql`now() - make_interval(mins => ${STORE_CONFIG.cancelWindowMinutes})`;

/** SQL: the order is still inside its cancel window, by the database clock. */
export const insideCancelWindow = () => sql<boolean>`${orders.createdAt} > ${windowStart()}`;

/** SQL: the cancel window is over, by the database clock. */
export const afterCancelWindow = () => sql<boolean>`${orders.createdAt} <= ${windowStart()}`;

/** Everything that must be true for a customer's cancel to start. One place, used by the claim and the page. */
function cancelableWhere(orderId: number) {
  return and(
    eq(orders.id, orderId),
    eq(orders.paymentStatus, "paid"),
    inArray(orders.fulfillmentStatus, OPEN_FULFILLMENT_STATUSES),
    isNull(orders.shippoTransactionId),
    isNull(orders.labelClaimedAt),
    isNull(orders.canceledAt),
    insideCancelWindow(),
    sql`not (${orders.needsAttention} and coalesce(${orders.attentionReason}, '') like ${`${OVERSOLD_REASON_PREFIX}%`})`,
    or(
      isNull(orders.cancelClaimedAt),
      lt(orders.cancelClaimedAt, sql`now() - make_interval(mins => ${CLAIM_TIMEOUT_MINUTES})`),
    ),
  );
}

// ---- Why a cancel is refused ----

type RefusalFacts = Pick<
  Order,
  | "paymentStatus"
  | "fulfillmentStatus"
  | "shippoTransactionId"
  | "labelClaimedAt"
  | "cancelClaimedAt"
  | "canceledAt"
  | "needsAttention"
  | "attentionReason"
> & { inWindow: boolean };

/** The plain-language reason a cancel was refused, for the order in these facts. */
export function cancelRefusalReason(order: RefusalFacts): string {
  if (order.canceledAt || order.fulfillmentStatus === "canceled") {
    return "This order is already canceled.";
  }
  if (order.fulfillmentStatus === "shipped" || order.shippoTransactionId) {
    return "This order has already shipped, so it can no longer be canceled.";
  }
  if (order.paymentStatus !== "paid") {
    return "This order has already been refunded.";
  }
  if (order.needsAttention && order.attentionReason?.startsWith(OVERSOLD_REASON_PREFIX)) {
    return "This order was already refunded because an item sold out.";
  }
  if (!order.inWindow) {
    return cancelWindowPassedText();
  }
  if (order.cancelClaimedAt) {
    return "This order is already being canceled. Refresh the page in a minute.";
  }
  if (order.labelClaimedAt) {
    return "We have started getting this order ready to ship, so it can no longer be canceled.";
  }
  return "This order can't be canceled right now.";
}

async function loadFacts(db: Db, orderId: number) {
  const [row] = await db
    .select({ order: orders, inWindow: insideCancelWindow() })
    .from(orders)
    .where(eq(orders.id, orderId));
  return row ? { ...row.order, inWindow: Boolean(row.inWindow) } : null;
}

export type CancelState =
  /** `remainingMs` is how long is left by the database clock, so a browser with a wrong clock still hides the button on time. */
  | { canCancel: true; deadline: Date; remainingMs: number }
  /** `note` is a sentence for the order page, or null when the status already says it all. */
  | { canCancel: false; note: string | null };

/**
 * What the order page shows. "Can cancel" is decided by the same conditions as the claim,
 * on the database clock. When not, a note is returned only for an order that is still waiting
 * to ship (otherwise the status headline already tells the story).
 */
export async function getCancelState(db: Db, order: Pick<Order, "id" | "createdAt">): Promise<CancelState> {
  const [ok] = await db
    .select({
      remainingMs: sql<string>`(extract(epoch from (${orders.createdAt} + make_interval(mins => ${STORE_CONFIG.cancelWindowMinutes}) - now())) * 1000)::float8`,
    })
    .from(orders)
    .where(cancelableWhere(order.id));
  if (ok) {
    return {
      canCancel: true,
      deadline: cancelDeadline(order.createdAt),
      remainingMs: Math.max(0, Number(ok.remainingMs)),
    };
  }

  const facts = await loadFacts(db, order.id);
  const open =
    facts !== null &&
    facts.paymentStatus === "paid" &&
    (OPEN_FULFILLMENT_STATUSES as readonly string[]).includes(facts.fulfillmentStatus) &&
    !facts.canceledAt;
  return { canCancel: false, note: open ? cancelRefusalReason(facts) : null };
}

// ---- Canceling ----

/**
 * The customer's cancel. Safe to call any number of times, also at the same time:
 *
 * 1. An atomic UPDATE claims the order (see `cancelableWhere`). Only one caller gets the row.
 *    From this moment no label can be bought (buy-label.ts refuses a claimed order).
 * 2. A full Stripe refund, with an idempotency key built from the Checkout Session id (unique
 *    across every database sharing the Stripe account). If Stripe refuses, the claim is released.
 * 3. `completeCancel` does the rest. If the process dies between 2 and 3, the `charge.refunded`
 *    webhook calls `completeCancel` for the claimed order.
 *
 * A failure in step 3 does not undo the refund: the customer is told the cancel worked, and the
 * webhook finishes whatever is left.
 */
export async function cancelOrder(orderId: number, deps: CancelDeps): Promise<CancelResult> {
  const { db, stripe } = deps;

  const [claimed] = await db
    .update(orders)
    .set({ cancelClaimedAt: sql`now()` })
    .where(cancelableWhere(orderId))
    .returning();

  if (!claimed) {
    const facts = await loadFacts(db, orderId);
    if (!facts) return fail("That order could not be found.");
    if (facts.canceledAt) return { ok: true, message: "This order is already canceled." };
    return fail(cancelRefusalReason(facts));
  }

  if (!claimed.stripePaymentIntentId) {
    await releaseClaim(db, orderId);
    return fail("We couldn't find the payment for this order. Please contact us and we'll cancel it for you.");
  }

  let refundId: string;
  try {
    const refund = await stripe.refunds.create(
      {
        payment_intent: claimed.stripePaymentIntentId,
        reason: "requested_by_customer",
        metadata: { orderId: String(orderId), reason: "customer_cancel" },
      },
      // The session id is unique across local development, test databases and staging, which
      // share one Stripe sandbox; the local order id is not.
      { idempotencyKey: `customer-cancel-${claimed.stripeCheckoutSessionId}` },
    );
    refundId = refund.id;
  } catch (error) {
    // Idempotency keys expire after a day; a late retry finds the refund already made.
    if ((error as { code?: string }).code === "charge_already_refunded") {
      refundId = "already_refunded";
    } else {
      reportError(error, { label: `Customer cancel: refund for order ${orderId} failed` });
      await releaseClaim(db, orderId);
      return fail(
        "We couldn't refund this order just now, so it has not been canceled. Please try again in a few minutes.",
      );
    }
  }

  try {
    await completeCancel(orderId, deps, refundId);
  } catch (error) {
    reportError(error, { label: `Customer cancel: finishing order ${orderId} failed after the refund` });
  }

  return {
    ok: true,
    message: `Your order is canceled. We refunded ${formatPrice(claimed.totalCents)} to your original payment method; it can take 5 to 10 business days to appear.`,
  };
}

async function releaseClaim(db: Db, orderId: number) {
  await db
    .update(orders)
    .set({ cancelClaimedAt: null })
    .where(and(eq(orders.id, orderId), isNull(orders.canceledAt)))
    .catch((error) => reportError(error, { label: `Could not release the cancel claim on order ${orderId}` }));
}

/**
 * Finishes a customer's cancel after the Stripe refund exists. Idempotent and safe to run twice
 * at once; the customer's cancel and the `charge.refunded` webhook both call it:
 *
 * - the order becomes `canceled` and its items go back into stock, in ONE transaction that only
 *   the first caller wins (so stock is returned exactly once);
 * - the order's unused thank-you code is switched off;
 * - the cancellation email is claimed with an atomic UPDATE and sent once.
 *
 * Does nothing for an order without a cancel claim. Every step is attempted; if any failed, throws
 * at the end so the webhook answers 5xx and Stripe retries (each step then repeats safely).
 */
export async function completeCancel(
  orderId: number,
  deps: CancelDeps,
  refundId?: string,
): Promise<void> {
  const { db } = deps;

  await db.transaction(async (tx) => {
    const [done] = await tx
      .update(orders)
      .set({
        fulfillmentStatus: "canceled",
        canceledAt: sql`now()`,
        ...(refundId ? { cancelRefundId: refundId } : {}),
      })
      .where(
        and(
          eq(orders.id, orderId),
          isNotNull(orders.cancelClaimedAt),
          isNull(orders.canceledAt),
          inArray(orders.fulfillmentStatus, OPEN_FULFILLMENT_STATUSES),
        ),
      )
      .returning({ id: orders.id });
    if (!done) return;

    // Back on the shelf: the items never left it. Smallest variant id first, like checkout, so
    // two transactions touching the same variants lock them in the same order.
    const lines = await tx
      .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    const restock = new Map<number, number>();
    for (const line of lines) {
      if (line.variantId !== null) {
        restock.set(line.variantId, (restock.get(line.variantId) ?? 0) + line.quantity);
      }
    }
    for (const [variantId, quantity] of [...restock].sort((a, b) => a[0] - b[0])) {
      await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} + ${quantity}` })
        .where(eq(variants.id, variantId));
    }
  });

  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order?.canceledAt) return;

  // Credit the customer spent comes back as a new code. Never throws (a failure flags the order
  // instead), and runs before the email so the email can name the code.
  await returnStoreCredit(deps, orderId);

  const problems: unknown[] = [];

  try {
    const result = await deactivateUnusedCodesForOrder(deps, orderId, CODE_OFF_REASON_CANCELED);
    if (result.failed > 0) problems.push(new Error(`${result.failed} discount code(s) could not be switched off`));
  } catch (error) {
    problems.push(error);
  }

  try {
    await sendCancelEmailOnce(orderId, deps);
  } catch (error) {
    problems.push(error);
  }

  if (problems.length > 0) {
    for (const problem of problems) {
      reportError(problem, { label: `Finishing the cancel of order ${orderId}: a step failed` });
    }
    throw new Error(`Cancel of order ${orderId} is saved, but ${problems.length} follow-up step(s) failed`);
  }
}

/** Sends the cancellation email once. Throws if sending fails (and un-claims so a retry sends it). */
export async function sendCancelEmailOnce(
  orderId: number,
  deps: Pick<CancelDeps, "db" | "sendEmail">,
): Promise<void> {
  const { db } = deps;
  const claimed = await db
    .update(orders)
    .set({ cancelEmailSentAt: new Date() })
    .where(
      and(eq(orders.id, orderId), isNotNull(orders.canceledAt), isNull(orders.cancelEmailSentAt)),
    )
    .returning({ id: orders.id });
  if (claimed.length === 0) return;

  try {
    const view = await getOrderView(db, orderId);
    if (!view) throw new Error(`Order ${orderId} not found`);
    const returnedCredit = await getReturnedCredit(db, view.order);
    await deps.sendEmail(orderCanceledEmail({ ...view, returnedCredit }));
  } catch (error) {
    await db.update(orders).set({ cancelEmailSentAt: null }).where(eq(orders.id, orderId));
    throw error;
  }
}
