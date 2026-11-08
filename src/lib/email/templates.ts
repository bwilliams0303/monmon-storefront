import { formatPrice } from "@/lib/catalog/format";
import { FREE_BANDANA_LABEL, isFreeBandanaLine } from "@/lib/cart/free-bandana";
import type { Order, OrderItem } from "@/lib/db/schema";
import { cancelDeadline, formatMoment } from "@/lib/orders/cancel-window";
import {
  addressLines,
  formatOrderDate,
  safeHttpUrl,
  totalsRows,
} from "@/lib/orders/display";
import { SITE_NAME, absoluteUrl, contactUrl, siteUrl } from "@/lib/site";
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

/**
 * An order line, with its picture when one was loaded (see `attachItemImages`). `jpegUrl` is the
 * JPEG copy of the picture: the stored image is WebP, which Outlook for desktop cannot show.
 */
export type EmailItem = OrderItem & {
  image?: { url: string; alt: string; jpegUrl?: string } | null;
};

type OrderEmailInput = {
  order: Order;
  items: readonly EmailItem[];
};

/** The thank-you code as the confirmation email shows it (what `issueThankYouCode` returns). */
export type EmailThankYouCode = {
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  activatesAt: Date | null;
  expiresAt: Date | null;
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
  const url = item.image?.jpegUrl ?? item.image?.url;
  if (!url) return null;
  try {
    return safeHttpUrl(absoluteUrl(url));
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
<td valign="top" style="padding:0 12px;font-family:${SANS};font-size:16px;line-height:24px;color:${COLORS.text};">${escapeHtml(item.productName)}<br><span style="font-size:14px;line-height:22px;color:${COLORS.muted};">${escapeHtml(item.variantLabel)}${isFreeBandanaLine(item) ? `<br>${FREE_BANDANA_LABEL}` : ""}<br>Qty ${item.quantity}</span></td>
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
          `${item.quantity} x ${item.productName} (${item.variantLabel}${isFreeBandanaLine(item) ? `, ${FREE_BANDANA_LABEL.toLowerCase()}` : ""}): ${formatPrice(item.unitPriceCents * item.quantity)}`,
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

/**
 * "Need help?" with a Contact Us button that opens the contact form with this order's number
 * filled in. No email address appears anywhere: every customer message starts at the form.
 */
export function needHelpSection(order: Pick<Order, "id">, topic?: string): Section {
  const url = contactUrl({ order: orderNumber(order), topic });
  const intro = paragraph("Need help?");
  const action = button("Contact Us", url, "secondary");
  return { html: intro.html + action.html, text: `Need help? Contact us: ${url}` };
}

/**
 * Plain text, no link: the "View your order" button just below it is the only link. An account
 * order's button leads to the account (sign in, pick the order); a guest order's button opens the
 * private order page, which has the cancel button itself.
 */
function cancelNote(order: Order): Section {
  const until = formatMoment(cancelDeadline(order.createdAt), order.createdAt);
  const how =
    order.customerId !== null
      ? "open your account, choose this order, then select Cancel order"
      : "select View your order below, then Cancel order";
  const text = `Changed your mind? Until ${until} you can cancel for a full refund: ${how}.`;
  return {
    html: block(
      `<p style="margin:0;font-size:15px;line-height:24px;color:${COLORS.muted};">Changed your mind? Until <strong style="color:${COLORS.text};">${escapeHtml(until)}</strong> you can cancel for a full refund: ${escapeHtml(how)}.</p>`,
      24,
    ),
    text,
  };
}

/** Store credit given back as a new code when a full refund would otherwise lose it. */
export type EmailReturnedCredit = { code: string; amountCents: number };

function returnedCreditSection(credit: EmailReturnedCredit | null | undefined): Section {
  if (!credit) return EMPTY_SECTION;
  const sentence = `We've also returned your ${formatPrice(credit.amountCents)} store credit as a new code: ${credit.code}.`;
  const intro = paragraph(sentence);
  const box = callout("", credit.code);
  return { html: intro.html + box.html, text: sentence };
}

/** The one-time thank-you code, switched on once the cancel window has passed. Empty without a code. */
function thankYouSection(order: Order, code: EmailThankYouCode | null | undefined): Section {
  if (!code) return EMPTY_SECTION;
  const value =
    code.percentOff !== null
      ? `${code.percentOff}% off`
      : `${formatPrice(code.amountOffCents ?? 0)} off`;
  const when = [
    code.activatesAt ? `works from ${formatMoment(code.activatesAt, order.createdAt)}` : "works right away",
    code.expiresAt ? `until ${formatOrderDate(code.expiresAt)}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const note = `One use. It ${when}.`;
  const intro = paragraph("As a thank-you, here is a code for your next order:");
  const box = callout(`${value} your next order`, code.code, note);
  return { html: intro.html + box.html, text: `${intro.text}\n${box.text}` };
}

// ---------------------------------------------------------------------------
// Order emails
// ---------------------------------------------------------------------------

/**
 * Sent once when an order is created. Carries the order's one-time thank-you code when it has
 * one (`thankYouCode`), and says when the customer can still cancel for a full refund.
 */
export function orderConfirmationEmail(
  input: OrderEmailInput & { thankYouCode?: EmailThankYouCode | null },
): EmailMessage {
  const { order, items } = input;
  const number = orderNumber(order);
  const subject = `Your ${SITE_NAME} order ${number}`;
  const sections: Section[] = [
    heading("Thank you for your order"),
    paragraph("We have received your payment and are getting your order ready."),
    orderMeta(order),
    cancelNote(order),
    viewOrderButton(order),
    itemsSection(items, "Your order"),
    totalsSection(order),
    addressSection(order),
    labelled("What happens next", [
      "We will pack your order. We will notify you when your tracking number has been issued (this will be in another email).",
      "You can check on your order any time with the button above.",
    ]),
    thankYouSection(order, input.thankYouCode),
    needHelpSection(order),
  ];
  const body = emailShell({
    title: subject,
    preheader: `Thank you! We received your order ${number}.`,
    sections,
  });
  return { to: order.email, subject, ...body };
}

/** Sent once when the customer cancels their order inside the cancel window. */
export function orderCanceledEmail(
  input: OrderEmailInput & { returnedCredit?: EmailReturnedCredit | null },
): EmailMessage {
  const { order, items } = input;
  const number = orderNumber(order);
  const subject = `Your ${SITE_NAME} order ${number} is canceled`;
  const intro =
    `Your order ${number} is canceled, as you asked. We have refunded the full amount (${formatPrice(order.totalCents)}) ` +
    `to your original payment method. Refunds usually take 5 to 10 business days to appear.`;
  const sections: Section[] = [
    heading("Your order is canceled"),
    paragraph(intro),
    returnedCreditSection(input.returnedCredit),
    orderMeta(order),
    viewOrderButton(order),
    itemsSection(items, "What was in the order"),
    totalsSection(order),
    needHelpSection(order),
  ];
  const body = emailShell({
    title: subject,
    preheader: `Order ${number} is canceled and refunded.`,
    sections,
  });
  return { to: order.email, subject, ...body };
}

/** Sent when payment completed but stock ran out; the whole order is refunded. */
export function orderApologyEmail(
  input: OrderEmailInput & { returnedCredit?: EmailReturnedCredit | null },
): EmailMessage {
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
    returnedCreditSection(input.returnedCredit),
    orderMeta(order),
    viewOrderButton(order),
    itemsSection(items, "Here is what was in the order"),
    totalsSection(order),
    needHelpSection(order),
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
    needHelpSection(order),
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
