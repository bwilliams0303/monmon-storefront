import "server-only";
import { env } from "@/lib/env";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export type SendEmail = (message: EmailMessage) => Promise<void>;

/**
 * The address replies are pointed at: `no-reply@` on the sender's own domain, taken from
 * SES_FROM_EMAIL ("orders@wearmonmon.com" or "Mon Mon <orders@wearmonmon.com>"). The store has
 * no customer-service inbox yet, so replies must not land in the sending mailbox. Null when the
 * sender has no readable domain (then no Reply-To is set).
 */
export function noReplyAddress(from: string): string | null {
  const match = /@([a-z0-9][a-z0-9.-]*\.[a-z]{2,})>?\s*$/i.exec(from.trim());
  return match ? `no-reply@${match[1].toLowerCase()}` : null;
}

/**
 * Sends one email. In production this goes through SES from `SES_FROM_EMAIL`;
 * everywhere else (local dev, tests) there is no SES, so the message is logged.
 * Throws when SES rejects it so callers can retry.
 */
export const sendEmail: SendEmail = async (message) => {
  if (process.env.NODE_ENV !== "production") {
    console.info(
      `[email] (not sent outside production) to=${message.to} subject=${message.subject}\n${message.text}`,
    );
    return;
  }

  // Loaded lazily so dev and tests never touch the AWS SDK.
  const { SESv2Client, SendEmailCommand } = await import("@aws-sdk/client-sesv2");
  const client = new SESv2Client({});
  const from = env().SES_FROM_EMAIL;
  const replyTo = noReplyAddress(from);
  await client.send(
    new SendEmailCommand({
      FromEmailAddress: from,
      ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
      Destination: { ToAddresses: [message.to] },
      Content: {
        Simple: {
          Subject: { Data: message.subject, Charset: "UTF-8" },
          Body: {
            Html: { Data: message.html, Charset: "UTF-8" },
            Text: { Data: message.text, Charset: "UTF-8" },
          },
        },
      },
    }),
  );
};
