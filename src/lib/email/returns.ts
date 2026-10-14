import { formatPrice } from "@/lib/catalog/format";
import type { Order } from "@/lib/db/schema";
import { BUSINESS_FACTS } from "@/lib/policies/business-facts";
import { SITE_NAME, absoluteUrl } from "@/lib/site";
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
  labelled,
  paragraph,
  type Section,
} from "./layout";
import { orderNumber, orderViewUrl } from "./templates";

// Emails for returns and store credit. They use the shared look from layout.ts; the wording is here
// so it is easy to review in one place.

/**
 * A small muted line pointing to the returns policy and the contact address (a link only when it is
 * a real address). These emails can't be replied to, so never tell the customer to reply.
 */
function contactLine(): Section {
  const email = BUSINESS_FACTS.contactEmail;
  const policy = absoluteUrl("/policies/returns");
  const text = `Questions? See our returns policy (${policy}) or email us at ${email}.`;
  const link = /^[^\s@<>]+@[^\s@<>]+$/.test(email)
    ? `<a href="mailto:${escapeHtml(email)}" style="color:${COLORS.heading};">${escapeHtml(email)}</a>`
    : escapeHtml(email);
  return {
    html: block(
      `<p style="margin:0;font-size:14px;line-height:22px;color:${COLORS.muted};">Questions? See our <a href="${escapeHtml(policy)}" style="color:${COLORS.heading};">returns policy</a> or email us at ${link}.</p>`,
      24,
    ),
    text,
  };
}

type OrderRef = Pick<Order, "id" | "email" | "viewToken">;

/**
 * The store credit code. `source` says why it exists: a return, or what was left on a code the
 * customer used on an order (Stripe takes off at most the order's items).
 */
export function storeCreditEmail(input: {
  order: OrderRef;
  amountCents: number;
  code: string;
  source: "return" | "leftover";
}): EmailMessage {
  const { order, amountCents, code, source } = input;
  const number = orderNumber(order);
  const amount = formatPrice(amountCents);
  const subject = `Your ${SITE_NAME} store credit`;
  const intro =
    source === "return"
      ? `Thank you for sending your items back. We have added ${amount} of store credit for your return from order ${number}.`
      : `Your order ${number} used less of your store credit than the code was worth, so here is the rest: ${amount}, as a new code.`;
  const sections: Section[] = [
    heading(source === "return" ? "Your store credit" : "The rest of your store credit"),
    paragraph(intro),
    callout("Your store credit code", code, `Worth ${amount}. It never expires.`),
    labelled("How to use it", [
      "At checkout, type the code into the promotion code box and choose Apply.",
      "A code works for one checkout, and one code can be used per checkout.",
      "If your order costs less than the code is worth, we will email you a new code for the rest.",
    ]),
    paragraph(
      "Please keep this email safe and treat the code like cash: anyone who has it can spend it, and we can't replace a code that was lost or shared.",
    ),
    button("Start shopping", absoluteUrl("/collections/all"), "secondary"),
    contactLine(),
  ];
  const body = emailShell({ title: subject, preheader: `${amount} of store credit, ready to use.`, sections });
  return { to: order.email, subject, ...body };
}

/** Sent after a partial refund to the customer's card for our own mistake. */
export function refundEmail(input: {
  order: OrderRef;
  amountCents: number;
  includesShipping: boolean;
}): EmailMessage {
  const { order, amountCents, includesShipping } = input;
  const number = orderNumber(order);
  const amount = formatPrice(amountCents);
  const subject = `Your ${SITE_NAME} refund is on its way`;
  const sections: Section[] = [
    heading("Your refund is on its way"),
    paragraph(
      `We have refunded ${amount} to your original payment method for order ${number}${includesShipping ? ", including the shipping you paid" : ""}. We are sorry about the trouble.`,
    ),
    paragraph(
      `Refunds usually show up within ${BUSINESS_FACTS.refundProcessingDays}, though your bank can take a few more days.`,
    ),
    button("View your order", orderViewUrl(order), "secondary"),
    contactLine(),
  ];
  const body = emailShell({ title: subject, preheader: `${amount} is on its way back to your card.`, sections });
  return { to: order.email, subject, ...body };
}

/** Sent with a prepaid return label when the mistake was ours. */
export function returnLabelEmail(input: {
  order: OrderRef;
  labelUrl: string;
  trackingNumber: string | null;
  trackingUrl: string | null;
  carrier: string | null;
}): EmailMessage {
  const { order, labelUrl, trackingNumber, trackingUrl, carrier } = input;
  const number = orderNumber(order);
  const subject = `Your ${SITE_NAME} prepaid return label`;
  const sections: Section[] = [
    heading("Your prepaid return label"),
    paragraph(
      `We are sorry about the problem with order ${number}. Here is a prepaid label to send the item back. It costs you nothing.`,
    ),
    button("Print your return label", labelUrl),
    labelled("How to send it back", [
      "1. Print the label and stick it on the outside of the package. Cover any old labels.",
      "2. Put the item in the package with its tags still attached.",
      `3. Drop it off with ${carrier ?? "the carrier"}.`,
      "Once we have it, we will send your replacement or refund your card, whichever you picked.",
    ]),
    trackingNumber ? callout("Return tracking number", trackingNumber, carrier ?? undefined) : EMPTY_SECTION,
    button("Track the return", trackingUrl, "secondary"),
    contactLine(),
  ];
  const body = emailShell({ title: subject, preheader: "Print this label and send the item back for free.", sections });
  return { to: order.email, subject, ...body };
}
