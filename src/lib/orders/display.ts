import { formatPrice } from "@/lib/catalog/format";
import type { Order } from "@/lib/db/schema";
import { SHOP_TIME_ZONE } from "@/lib/store-config";

// Pure helpers shared by the order pages and the emails. No database or server-only imports.

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: SHOP_TIME_ZONE,
});

/** Order number shown to customers and admins: "MM-" plus the order id, with no padding (MM-1497). */
export function orderNumber(order: Pick<Order, "id">): string {
  return `MM-${order.id}`;
}

/** "Oct 13, 2026", in the shop's time zone. */
export function formatOrderDate(date: Date): string {
  return dateFormat.format(date);
}

/** The URL when it is http(s), else null (tracking links come from a carrier API; never trust the scheme). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function addressLines(order: Pick<Order, "shippingAddress">): string[] {
  const a = order.shippingAddress;
  if (!a) return [];
  return [
    a.name,
    a.line1,
    a.line2,
    [a.city, a.state, a.postalCode].filter(Boolean).join(", "),
    a.country,
  ].filter((line): line is string => Boolean(line));
}

type TotalsOrder = Pick<
  Order,
  | "subtotalCents"
  | "discountCents"
  | "shippingCents"
  | "shippingRateName"
  | "taxCents"
  | "totalCents"
>;

/** The totals block, in display order. The last row is always the total. */
export function totalsRows(order: TotalsOrder): [string, string][] {
  const rows: [string, string][] = [["Subtotal", formatPrice(order.subtotalCents)]];
  if (order.discountCents > 0) {
    rows.push(["Discount", `-${formatPrice(order.discountCents)}`]);
  }
  rows.push([
    order.shippingRateName ? `Shipping (${order.shippingRateName})` : "Shipping",
    formatPrice(order.shippingCents),
  ]);
  rows.push(["Tax", formatPrice(order.taxCents)], ["Total", formatPrice(order.totalCents)]);
  return rows;
}

export type OrderProgress = {
  headline: "Received" | "Shipped" | "Canceled";
  /** One plain sentence under the headline. */
  detail: string;
  /** Shown next to the headline when money was returned. */
  refund: "Refunded" | "Partially refunded" | null;
};

/** The friendly status for a customer. On hold is internal, so it reads as received. */
export function orderProgress(
  order: Pick<Order, "paymentStatus" | "fulfillmentStatus">,
): OrderProgress {
  const refund =
    order.paymentStatus === "refunded"
      ? "Refunded"
      : order.paymentStatus === "partially_refunded"
        ? "Partially refunded"
        : null;
  if (order.fulfillmentStatus === "shipped") {
    return { headline: "Shipped", detail: "Your order is on its way.", refund };
  }
  if (order.fulfillmentStatus === "canceled") {
    return { headline: "Canceled", detail: "This order was canceled.", refund };
  }
  return {
    headline: "Received",
    detail: "We have your order and are getting it ready to ship.",
    refund,
  };
}
