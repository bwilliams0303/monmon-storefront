import { formatPrice } from "@/lib/catalog/format";
import type { Order, OrderItem } from "@/lib/db/schema";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import {
  addressLines,
  formatOrderDate,
  safeHttpUrl,
  totalsRows,
} from "@/lib/orders/display";
import { SITE_NAME, absoluteUrl, siteUrl } from "@/lib/site";
import type { EmailMessage } from "./index";
import {
  COLORS,
  EMPTY_SECTION,
  block,
  button,
  callout,
  emailShell,
  escapeHtml,
  heading,
  labelHtml,
  labelled,
  paragraph,
  type Section,
} from "./layout";

/** An order line, with its picture when one was loaded (see `attachItemImages`). */
export type EmailItem = OrderItem & { image?: { url: string; alt: string } | null };

type OrderEmailInput = {
  order: Order;
  items: readonly EmailItem[];
};

/** Order number shown to customers. TODO: confirm the format with the owner. */
export function orderNumber(order: Pick<Order, "id">): string {
  return `MM-${order.id}`;
}

/** The private page for this order. The token in the link is the only credential. */
export function orderViewUrl(order: Pick<Order, "viewToken">): string {
  return `${siteUrl()}/orders/${order.viewToken}`;
}

const SANS = "Jost,Helvetica,Arial,sans-serif";
const PHOTO = 80;

// ---------------------------------------------------------------------------
// Sections. Each returns both formats; the emails below pick and order them.
// ---------------------------------------------------------------------------

function orderMeta(order: Order): Section {
  const placed = formatOrderDate(order.createdAt);
  const cell = (label: string, value: string, pad: string) =>
    `<td valign="top" style="padding:${pad};">${labelHtml(label)}<div style="font-family:${SANS};font-size:18px;line-height:28px;color:${COLORS.heading};">${escapeHtml(value)}</div></td>`;
  return {
    html: block(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${COLORS.line};border-bottom:1px solid ${COLORS.line};"><tr>${cell("Order number", orderNumber(order), "16px 16px 16px 0")}${cell("Placed", placed, "16px 0")}</tr></table>`,
    ),
    text: `Order number: ${orderNumber(order)}\nPlaced: ${placed}`,
  };
}

function viewOrderButton(order: Order, style: "primary" | "secondary" = "primary"): Section {
  return button("View your order", orderViewUrl(order), style);
}

/** An absolute http(s) image URL, or null. Order data is untrusted; so is a stored image URL. */
function photoSrc(item: EmailItem): string | null {
  if (!item.image?.url) return null;
  try {
    return safeHttpUrl(absoluteUrl(item.image.url));
  } catch {
    return null;
  }
}

function itemsSection(items: readonly EmailItem[], title: string): Section {
  const rows = items.map((item) => {
    const src = photoSrc(item);
    const alt = item.image?.alt || item.productName;
    const photo = src
      ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${PHOTO}" height="${PHOTO}" style="display:block;width:${PHOTO}px;height:${PHOTO}px;border:0;object-fit:cover;background:${COLORS.page};">`
      : `<div style="width:${PHOTO}px;height:${PHOTO}px;background:${COLORS.page};">&nbsp;</div>`;
    return `<tr><td style="border-top:1px solid ${COLORS.line};padding:16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="${PHOTO}" valign="top" style="width:${PHOTO}px;">${photo}</td>
<td valign="top" style="padding:0 12px;font-family:${SANS};font-size:16px;line-height:24px;color:${COLORS.text};">${escapeHtml(item.productName)}<br><span style="font-size:14px;line-height:22px;color:${COLORS.muted};">${escapeHtml(item.variantLabel)}<br>Qty ${item.quantity}</span></td>
<td valign="top" align="right" style="font-family:${SANS};font-size:16px;line-height:24px;color:${COLORS.text};white-space:nowrap;">${escapeHtml(formatPrice(item.unitPriceCents * item.quantity))}</td>
</tr></table></td></tr>`;
  });
  return {
    html: block(
      `${labelHtml(title)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;">${rows.join("")}<tr><td style="border-top:1px solid ${COLORS.line};font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`,
      12,
    ),
    text: [
      `${title}:`,
      ...items.map(
        (item) =>
          `${item.quantity} x ${item.productName} (${item.variantLabel}): ${formatPrice(item.unitPriceCents * item.quantity)}`,
      ),
    ].join("\n"),
  };
}

function totalsSection(order: Order): Section {
  const rows = totalsRows(order);
  const last = rows.length - 1;
  const cells = rows.map(([label, value], index) => {
    const style = `padding:${index === last ? "10px 0 0 0" : "2px 0"};font-family:${SANS};font-size:${index === last ? 18 : 15}px;line-height:24px;color:${index === last ? COLORS.heading : COLORS.muted};`;
    const top = index === last ? `border-top:1px solid ${COLORS.line};` : "";
    return `<tr><td style="${style}${top}">${escapeHtml(label)}</td><td align="right" style="${style}${top}white-space:nowrap;">${escapeHtml(value)}</td></tr>`;
  });
  return {
    html: block(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${cells.join("")}</table>`,
    ),
    text: rows.map(([label, value]) => `${label}: ${value}`).join("\n"),
  };
}

function addressSection(order: Order): Section {
  const lines = addressLines(order);
  return lines.length > 0 ? labelled("Shipping address", lines) : EMPTY_SECTION;
}

function contactLine(): Section {
  const email = BUSINESS_FACTS.contactEmail;
  const text = `Questions about your order? Email us at ${email}.`;
  // The placeholder in business-facts is not an address yet; only link a real one.
  const link = /^[^\s@<>]+@[^\s@<>]+$/.test(email)
    ? `<a href="mailto:${escapeHtml(email)}" style="color:${COLORS.heading};">${escapeHtml(email)}</a>`
    : escapeHtml(email);
  return {
    html: block(
      `<p style="margin:0;font-size:14px;line-height:22px;color:${COLORS.muted};">Questions about your order? Email us at ${link}.</p>`,
      24,
    ),
    text,
  };
}

// ---------------------------------------------------------------------------
// Order emails
// ---------------------------------------------------------------------------

/** Sent once when an order is created and fulfilled. */
export function orderConfirmationEmail(input: OrderEmailInput): EmailMessage {
  const { order, items } = input;
  const number = orderNumber(order);
  const subject = `Your ${SITE_NAME} order ${number}`;
  const sections: Section[] = [
    heading("Thank you for your order"),
    paragraph("We have received your payment and are getting your order ready."),
    orderMeta(order),
    viewOrderButton(order),
    itemsSection(items, "Your order"),
    totalsSection(order),
    addressSection(order),
    labelled("What happens next", [
      "We will pack your order and email your tracking number as soon as it ships.",
      "You can check on your order any time with the button above.",
    ]),
    contactLine(),
  ];
  const body = emailShell({
    title: subject,
    preheader: `Thank you! We received your order ${number}.`,
    sections,
  });
  return { to: order.email, subject, ...body };
}

/** Sent when payment completed but stock ran out; the whole order is refunded. */
export function orderApologyEmail(input: OrderEmailInput): EmailMessage {
  const { order, items } = input;
  const number = orderNumber(order);
  const subject = `Your ${SITE_NAME} order ${number} was refunded`;
  const intro =
    `We are sorry: your payment went through, but one or more items in order ${number} ` +
    `sold out before we could set them aside. We have refunded the full amount (${formatPrice(order.totalCents)}) ` +
    `to your original payment method. Refunds usually appear within 5 to 10 business days.`;
  const sections: Section[] = [
    heading("We are sorry"),
    paragraph(intro),
    orderMeta(order),
    viewOrderButton(order),
    itemsSection(items, "Here is what was in the order"),
    totalsSection(order),
    contactLine(),
  ];
  const body = emailShell({
    title: subject,
    preheader: `Your order ${number} was refunded in full.`,
    sections,
  });
  return { to: order.email, subject, ...body };
}

/** Sent when the shipping label is bought: tracking number first, then the order. */
export function orderShippedEmail(input: OrderEmailInput): EmailMessage {
  const { order, items } = input;
  const number = orderNumber(order);
  const subject = `Your ${SITE_NAME} order ${number} has shipped`;
  const carrier = order.labelCarrier ?? "the carrier";
  const tracking: Section = order.trackingNumber
    ? callout("Tracking number", order.trackingNumber, order.labelCarrier ?? undefined)
    : EMPTY_SECTION;
  const sections: Section[] = [
    heading("Your order is on its way"),
    paragraph(`Good news: your order ${number} is on its way with ${carrier}.`),
    tracking,
    button("Track your package", order.trackingUrl),
    viewOrderButton(order, "secondary"),
    itemsSection(items, "In this shipment"),
    addressSection(order),
    contactLine(),
  ];
  const body = emailShell({
    title: subject,
    preheader: order.trackingNumber
      ? `Tracking number ${order.trackingNumber}`
      : `Order ${number} is on its way.`,
    sections,
  });
  return { to: order.email, subject, ...body };
}

// ---------------------------------------------------------------------------
// Password reset emails (same wording as before, in the branded shell)
// ---------------------------------------------------------------------------

/** Sent when someone asks to reset a password; carries the one-time code. */
export function passwordResetCodeEmail(input: {
  to: string;
  code: string;
  expiresInMinutes: number;
}): EmailMessage {
  const { to, code, expiresInMinutes } = input;
  const subject = `Your ${SITE_NAME} password reset code`;
  const body = emailShell({
    title: subject,
    preheader: `Your ${SITE_NAME} password reset code`,
    sections: [
      paragraph(`Use this code to reset your ${SITE_NAME} password:`),
      callout("", code),
      paragraph(`The code expires in ${expiresInMinutes} minutes and works once.`),
      paragraph(
        "If you did not ask to reset your password, you can ignore this email. Your password has not been changed.",
      ),
    ],
  });
  return { to, subject, ...body };
}

/** Sent instead of a code when the account signs in with Google and has no password to reset. */
export function passwordResetGoogleEmail(input: { to: string }): EmailMessage {
  const subject = `Sign in to ${SITE_NAME} with Google`;
  const body = emailShell({
    title: subject,
    preheader: subject,
    sections: [
      paragraph(
        `Someone asked to reset the password for this email address on ${SITE_NAME}. This account signs in with Google, so there is no password to reset.`,
      ),
      paragraph('Sign in with the "Continue with Google" button instead.'),
      paragraph("If this wasn't you, you can ignore this email. Nothing has changed."),
    ],
  });
  return { to: input.to, subject, ...body };
}
