import { formatPrice } from "@/lib/catalog/format";
import type { Order, OrderItem } from "@/lib/db/schema";
import { SITE_NAME } from "@/lib/site";
import type { EmailMessage } from "./index";

type OrderEmailInput = {
  order: Order;
  items: readonly OrderItem[];
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** Order number shown to customers. TODO: confirm the format with the owner. */
export function orderNumber(order: Pick<Order, "id">): string {
  return `MM-${order.id}`;
}

function addressLines(order: Order): string[] {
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

function totalsRows(order: Order): [string, string][] {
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

function renderOrder({ order, items }: OrderEmailInput) {
  const totals = totalsRows(order);
  const address = addressLines(order);

  const text = [
    `Order ${orderNumber(order)}`,
    "",
    ...items.map(
      (item) =>
        `${item.quantity} x ${item.productName} (${item.variantLabel}): ${formatPrice(item.unitPriceCents * item.quantity)}`,
    ),
    "",
    ...totals.map(([label, value]) => `${label}: ${value}`),
    "",
    "Shipping address:",
    ...address,
  ].join("\n");

  const row = (left: string, right: string) =>
    `<tr><td>${escapeHtml(left)}</td><td align="right">${escapeHtml(right)}</td></tr>`;
  const html = [
    `<p><strong>Order ${escapeHtml(orderNumber(order))}</strong></p>`,
    "<table>",
    ...items.map((item) =>
      row(
        `${item.quantity} x ${item.productName} (${item.variantLabel})`,
        formatPrice(item.unitPriceCents * item.quantity),
      ),
    ),
    ...totals.map(([label, value]) => row(label, value)),
    "</table>",
    `<p><strong>Shipping address</strong><br>${address.map(escapeHtml).join("<br>")}</p>`,
  ].join("\n");

  return { text, html };
}

/** Sent once when an order is created and fulfilled. */
export function orderConfirmationEmail(input: OrderEmailInput): EmailMessage {
  const body = renderOrder(input);
  const intro =
    "Thank you for your order. We have received your payment and will email you again when it ships.";
  return {
    to: input.order.email,
    subject: `Your ${SITE_NAME} order ${orderNumber(input.order)}`,
    text: `${intro}\n\n${body.text}\n`,
    html: `<p>${escapeHtml(intro)}</p>\n${body.html}`,
  };
}

/** Sent when payment completed but stock ran out; the whole order is refunded. */
export function orderApologyEmail(input: OrderEmailInput): EmailMessage {
  const body = renderOrder(input);
  const intro =
    `We are sorry: your payment went through, but one or more items in order ${orderNumber(input.order)} ` +
    `sold out before we could set them aside. We have refunded the full amount (${formatPrice(input.order.totalCents)}) ` +
    `to your original payment method. Refunds usually appear within 5 to 10 business days.`;
  return {
    to: input.order.email,
    subject: `Your ${SITE_NAME} order ${orderNumber(input.order)} was refunded`,
    text: `${intro}\n\nHere is what was in the order:\n\n${body.text}\n`,
    html: `<p>${escapeHtml(intro)}</p>\n<p>Here is what was in the order:</p>\n${body.html}`,
  };
}
