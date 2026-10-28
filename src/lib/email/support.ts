import type { EmailAttachment, EmailMessage } from "./index";
import { button, COLORS, emailShell, escapeHtml, heading, labelHtml, paragraph, type Section } from "./layout";
import { siteUrl } from "@/lib/site";
import { REPLY_WINDOW, topicLabel, type ContactTopic } from "@/lib/support/constants";

// The two emails the contact form sends (src/lib/support/submit.ts).

const SUPPORT_SENDER_NAME = "Mon Mon Support";
const SANS = "Jost,Helvetica,Arial,sans-serif";

export type SupportMessage = {
  email: string;
  name: string;
  topic: ContactTopic;
  order: string;
  subject: string;
  message: string;
  attachments: EmailAttachment[];
  /** The message looked like spam (see spam.ts): it still arrives, but is marked. */
  flagged: boolean;
  receivedAt: Date;
  /** Prefixes the subject outside production, so staging tests are obvious in the inbox. */
  stage: "development" | "staging" | "production";
};

/** Subject: `[staging] [Possible spam] [Contact · Billing or payment] Their subject`. */
export function supportSubject(input: Pick<SupportMessage, "topic" | "subject" | "flagged" | "stage">): string {
  const label = topicLabel(input.topic) ?? "Other";
  return [
    input.stage !== "production" ? `[${input.stage}] ` : "",
    input.flagged ? "[Possible spam] " : "",
    `[Contact · ${label}] `,
    input.subject,
  ].join("");
}

/** Every user value is escaped; line breaks in the message are kept. */
const withBreaks = (value: string) => escapeHtml(value).replace(/\n/g, "<br>");

function row(label: string, valueHtml: string): string {
  return `<tr><td style="padding:6px 16px 6px 0;vertical-align:top;white-space:nowrap;">${labelHtml(label)}</td><td style="padding:6px 0;font-family:${SANS};font-size:15px;line-height:22px;color:${COLORS.text};">${valueHtml}</td></tr>`;
}

/** The email to the owner's inbox. Reply-To is the customer, so Reply in Gmail answers them. */
export function supportStaffEmail(input: SupportMessage, to: string): EmailMessage {
  const label = topicLabel(input.topic) ?? "Other";
  const sender = input.name ? `${input.name} <${input.email}>` : input.email;
  const received = input.receivedAt.toUTCString();
  const files = input.attachments.length
    ? `${input.attachments.length} photo${input.attachments.length === 1 ? "" : "s"} attached`
    : "None";

  const rows: [string, string, string][] = [
    ["From", escapeHtml(sender), sender],
    ["Topic", escapeHtml(label), label],
    ...(input.order ? ([["Order", escapeHtml(input.order), input.order]] as [string, string, string][]) : []),
    ["Subject", escapeHtml(input.subject), input.subject],
    ["Attachments", escapeHtml(files), files],
    ["Received", escapeHtml(received), received],
    ...(input.stage !== "production"
      ? ([["Stage", escapeHtml(input.stage), input.stage]] as [string, string, string][])
      : []),
  ];
  const note = "Reply to this email to answer the customer.";
  const spamNote =
    "Possible spam: this message has links in an unusual place or too many of them. No confirmation was sent to the sender.";

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(supportSubject(input))}</title></head>
<body style="margin:0;padding:24px 12px;background:${COLORS.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;background:${COLORS.card};border:1px solid ${COLORS.line};"><tr><td style="padding:24px 28px;font-family:${SANS};color:${COLORS.text};">
${input.flagged ? `<p style="margin:0 0 16px 0;padding:10px 12px;background:${COLORS.accentSoft};font-size:14px;line-height:20px;">${escapeHtml(spamNote)}</p>` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" border="0">${rows.map(([name, valueHtml]) => row(name, valueHtml)).join("")}</table>
<div style="margin:20px 0 0 0;padding-top:16px;border-top:1px solid ${COLORS.line};font-size:16px;line-height:26px;">${withBreaks(input.message)}</div>
<p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:${COLORS.muted};">${escapeHtml(note)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  const text = [
    ...(input.flagged ? [spamNote, ""] : []),
    ...rows.map(([name, , plain]) => `${name}: ${plain}`),
    "",
    input.message,
    "",
    note,
    "",
  ].join("\n");

  return {
    to,
    replyTo: input.email,
    subject: supportSubject(input),
    html,
    text,
    ...(input.attachments.length ? { attachments: input.attachments } : {}),
  };
}

/**
 * The receipt to the customer. It deliberately repeats nothing the sender typed (no subject, message
 * or name), so the form can't be used to make us email someone else's address with text of the
 * attacker's choosing. It comes from "Mon Mon Support <no-reply@...>" and has no support address;
 * Reply-To stays the default no-reply.
 */
export function supportConfirmationEmail(input: {
  to: string;
  topic: ContactTopic;
  /** The no-reply address on the sending domain (`noReplyAddress(SES_FROM_EMAIL)`). Null keeps the default sender. */
  fromAddress?: string | null;
}): EmailMessage {
  const label = topicLabel(input.topic) ?? "your question";
  const contactUrl = `${siteUrl()}/contact`;
  const sections: Section[] = [
    heading("We got your message"),
    paragraph(`Thanks for writing to us. We received your message about "${label}".`),
    paragraph(
      `We'll reply to you at this email address, the one you entered in the form, within ${REPLY_WINDOW}. There's no need to send it again.`,
    ),
    paragraph("Need to add something, or have another question? You can send us another message any time."),
    button("Contact us", contactUrl, "secondary"),
  ];
  const { html, text } = emailShell({
    title: "We got your message: Mon Mon",
    preheader: `We'll reply within ${REPLY_WINDOW}.`,
    sections,
  });
  return {
    to: input.to,
    ...(input.fromAddress ? { from: { name: SUPPORT_SENDER_NAME, address: input.fromAddress } } : {}),
    subject: "We got your message: Mon Mon",
    html,
    text,
  };
}
