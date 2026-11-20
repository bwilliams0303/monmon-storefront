// Order statuses, labels and transition rules. Pure (no DB or server imports) so
// the schema, server code, client components and tests can all import it.
//
// An order has two independent statuses:
//   payment_status      set only by the Stripe webhook (never by an admin, never by a cancel)
//   fulfillment_status  changed by buying a label, by an admin (see below), or by the
//                       customer canceling inside the cancel window (lib/orders/cancel.ts)
//
// `canceled` therefore has three routes in: an admin after a full refund, the automatic
// oversold refund, and the customer's own cancel. The customer's cancel refunds in full at
// Stripe and sets `canceled` itself; the payment status still follows from the webhook.

import {
  LABEL_BLOCKED_BY_CANCEL_CLAIM,
  cancelDeadline,
  formatMoment,
  labelBlockedByCancelWindow,
} from "./cancel-window.ts";

export const PAYMENT_STATUSES = ["paid", "partially_refunded", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENT_STATUSES = ["unfulfilled", "on_hold", "shipped", "canceled"] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

/** Fulfillment statuses an order can still change from: not yet shipped or canceled. */
export const OPEN_FULFILLMENT_STATUSES = ["unfulfilled", "on_hold"] as const;

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  paid: "Paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

export const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
  unfulfilled: "Unfulfilled",
  on_hold: "On hold",
  shipped: "Shipped",
  canceled: "Canceled",
};

/** The fields the rules below look at. Any order row satisfies this. */
export type OrderStatusFields = {
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  /** Non-null once a Shippo label was purchased for the order. */
  shippoTransactionId: string | null;
};

export type StatusCheck = { ok: true } | { ok: false; reason: string };

const ok: StatusCheck = { ok: true };
const no = (reason: string): StatusCheck => ({ ok: false, reason });

/** Payment statuses for which we still hold the customer's money, so we may ship. */
export const SHIPPABLE_PAYMENT_STATUSES = [
  "paid",
  "partially_refunded",
] as const satisfies readonly PaymentStatus[];

export function isShippablePayment(status: PaymentStatus): boolean {
  return (SHIPPABLE_PAYMENT_STATUSES as readonly PaymentStatus[]).includes(status);
}

/**
 * Whether a shipping label may be bought for this order (single and bulk):
 * fulfillment `unfulfilled`, payment `paid` or `partially_refunded`, and the customer's
 * cancel window over. The window is only checked when `createdAt` is given; `now` is the
 * JavaScript clock unless the caller passes the database's. The real guard is the SQL claim
 * in buy-label.ts, which uses the database clock; this wording is what the admin reads.
 */
export function canBuyLabel(
  order: Pick<OrderStatusFields, "paymentStatus" | "fulfillmentStatus"> & {
    createdAt?: Date;
    cancelClaimedAt?: Date | null;
  },
  now: Date = new Date(),
): StatusCheck {
  switch (order.fulfillmentStatus) {
    case "shipped":
      return no("This order has already shipped. No second label was bought.");
    case "on_hold":
      return no("This order is on hold. Take it off hold before buying a label.");
    case "canceled":
      return no("This order is canceled, so no label can be bought.");
    case "unfulfilled":
      break;
  }
  if (!isShippablePayment(order.paymentStatus)) {
    return no("This order has been fully refunded, so no label can be bought.");
  }
  if (order.cancelClaimedAt) return no(LABEL_BLOCKED_BY_CANCEL_CLAIM);
  if (order.createdAt) {
    const deadline = cancelDeadline(order.createdAt);
    if (now.getTime() < deadline.getTime()) {
      return no(labelBlockedByCancelWindow(formatMoment(deadline, now)));
    }
  }
  return ok;
}

/**
 * Whether an admin may move an order's fulfillment status to `to`. Bulk actions
 * call this per order and report `reason` for the ones that fail.
 *
 * - unfulfilled <-> on_hold
 * - unfulfilled | on_hold -> shipped: only "shipped without a label" (pickup or
 *   hand delivery). Shipping WITH a label goes through buyLabel, which sets
 *   `shipped` itself; an order that already has a purchased label must finish
 *   through Buy label instead.
 * - shipped -> unfulfilled: only when no label was purchased
 * - unfulfilled | on_hold -> canceled: only when payment is `refunded`
 *   (a customer's own cancel does not come through here: cancel.ts sets `canceled` itself
 *   in the same step as its full refund)
 * - canceled is final
 */
export function canTransitionFulfillment(
  order: OrderStatusFields,
  to: FulfillmentStatus,
): StatusCheck {
  const from = order.fulfillmentStatus;
  const toLabel = FULFILLMENT_STATUS_LABELS[to].toLowerCase();

  if (from === to) return no(`This order is already ${toLabel}.`);
  if (from === "canceled") return no("A canceled order cannot be changed.");

  switch (to) {
    case "unfulfilled":
      if (from === "on_hold") return ok;
      // from === "shipped"
      return order.shippoTransactionId
        ? no("A shipping label was bought for this order, so it cannot be marked unfulfilled.")
        : ok;
    case "on_hold":
      return from === "unfulfilled" ? ok : no("A shipped order cannot be put on hold.");
    case "shipped":
      // from is unfulfilled or on_hold here
      return order.shippoTransactionId
        ? no("A label was already bought for this order. Use Buy label to finish it.")
        : ok;
    case "canceled":
      if (from === "shipped") return no("A shipped order cannot be canceled.");
      return order.paymentStatus === "refunded"
        ? ok
        : no("An order can only be canceled after it has been fully refunded.");
  }
}

/** Customer-facing status line, for example "Paid · Shipped". */
export function customerStatusLabel(
  order: Pick<OrderStatusFields, "paymentStatus" | "fulfillmentStatus">,
): string {
  const payment = PAYMENT_STATUS_LABELS[order.paymentStatus];
  // On hold is internal; the customer just sees that it has not shipped yet.
  const fulfillment =
    order.fulfillmentStatus === "unfulfilled" || order.fulfillmentStatus === "on_hold"
      ? "Not shipped yet"
      : FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus];
  return `${payment} · ${fulfillment}`;
}
