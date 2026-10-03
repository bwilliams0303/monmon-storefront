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

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Sent when the shipping label is bought: order number, items, carrier and tracking link. */
export function orderShippedEmail(input: OrderEmailInput): EmailMessage {
  const { order, items } = input;
  const number = orderNumber(order);
  const carrier = order.labelCarrier ?? "the carrier";
  const trackingUrl = safeHttpUrl(order.trackingUrl);
  const intro = `Good news: your order ${number} is on its way with ${carrier}.`;
  const trackingLine = order.trackingNumber ? `Tracking number: ${order.trackingNumber}` : "";

  const text = [
    intro,
    "",
    ...(trackingLine ? [trackingLine] : []),
    ...(trackingUrl ? [`Track your package: ${trackingUrl}`] : []),
    "",
    "In this shipment:",
    ...items.map((item) => `${item.quantity} x ${item.productName} (${item.variantLabel})`),
    "",
    "Shipping address:",
    ...addressLines(order),
  ].join("\n");

  const trackingHtml = trackingUrl
    ? `<p><a href="${escapeHtml(trackingUrl)}">Track your package</a>${
        order.trackingNumber ? ` (${escapeHtml(order.trackingNumber)})` : ""
      }</p>`
    : trackingLine
      ? `<p>${escapeHtml(trackingLine)}</p>`
      : "";
  const html = [
    `<p>${escapeHtml(intro)}</p>`,
    trackingHtml,
    "<p><strong>In this shipment</strong></p>",
    "<ul>",
    ...items.map(
      (item) =>
        `<li>${escapeHtml(`${item.quantity} x ${item.productName} (${item.variantLabel})`)}</li>`,
    ),
    "</ul>",
    `<p><strong>Shipping address</strong><br>${addressLines(order).map(escapeHtml).join("<br>")}</p>`,
  ]
    .filter(Boolean)
    .join("\n");

  return { to: order.email, subject: `Your ${SITE_NAME} order ${number} has shipped`, text, html };
}

/** Sent when someone asks to reset a password; carries the one-time code. */
export function passwordResetCodeEmail(input: {
  to: string;
  code: string;
  expiresInMinutes: number;
}): EmailMessage {
  const { to, code, expiresInMinutes } = input;
  const intro = `Use this code to reset your ${SITE_NAME} password:`;
  const expiry = `The code expires in ${expiresInMinutes} minutes and works once.`;
  const ignore =
    "If you did not ask to reset your password, you can ignore this email. Your password has not been changed.";
  return {
    to,
    subject: `Your ${SITE_NAME} password reset code`,
    text: `${intro}\n\n${code}\n\n${expiry}\n${ignore}\n`,
    html: `<p>${escapeHtml(intro)}</p>\n<p style="font-size:24px;letter-spacing:4px"><strong>${escapeHtml(code)}</strong></p>\n<p>${escapeHtml(expiry)}</p>\n<p>${escapeHtml(ignore)}</p>`,
  };
}

/** Sent instead of a code when the account signs in with Google and has no password to reset. */
export function passwordResetGoogleEmail(input: { to: string }): EmailMessage {
  const intro = `Someone asked to reset the password for this email address on ${SITE_NAME}. This account signs in with Google, so there is no password to reset.`;
  const next = 'Sign in with the "Continue with Google" button instead.';
  const ignore = "If this wasn't you, you can ignore this email. Nothing has changed.";
  return {
    to: input.to,
    subject: `Sign in to ${SITE_NAME} with Google`,
    text: `${intro}\n\n${next}\n${ignore}\n`,
    html: [intro, next, ignore].map((line) => `<p>${escapeHtml(line)}</p>`).join("\n"),
  };
}
