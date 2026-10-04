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
  await client.send(
    new SendEmailCommand({
      FromEmailAddress: env().SES_FROM_EMAIL,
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
