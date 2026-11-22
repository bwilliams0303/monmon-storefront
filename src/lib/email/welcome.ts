import { SITE_NAME, absoluteUrl, contactUrl } from "@/lib/site";
import type { EmailMessage } from "./index";
import { button, callout, emailShell, heading, labelled, paragraph, type Section } from "./layout";

/** The welcome code a new account gets. No order exists yet, so its "Need help?" points to the plain contact form. */
export function welcomeOfferEmail(input: { to: string; code: string; percentOff: number }): EmailMessage {
  const { to, code, percentOff } = input;
  const subject = `Welcome to Mon Mon: here's ${percentOff}% off`;
  const helpUrl = contactUrl();
  const sections: Section[] = [
    heading("Welcome to Mon Mon"),
    paragraph(`Thank you for creating an account. Here is ${percentOff}% off your first order.`),
    callout("Your welcome code", code, `${percentOff}% off one order. It has no expiry date.`),
    labelled("How to use it", [
      "Enter it in the Discount code box in your cart, then check out.",
      "It works once, for one order, and only when you're signed in to this account.",
    ]),
    button("Shop now", absoluteUrl("/collections/all")),
    // New accounts join the email list (src/lib/newsletter/account.ts); say so where they will read it.
    paragraph("You're on our email list, so you'll hear about new prints and offers. Every email has an unsubscribe link."),
    {
      html: paragraph("Need help?").html + button("Contact Us", helpUrl, "secondary").html,
      text: `Need help? Contact us: ${helpUrl}`,
    },
  ];
  const body = emailShell({
    title: subject,
    preheader: `Your ${SITE_NAME} welcome code: ${percentOff}% off your first order.`,
    sections,
  });
  return { to, subject, ...body };
}
