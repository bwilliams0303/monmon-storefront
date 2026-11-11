import "server-only";
import type { SendEmailCommandInput } from "@aws-sdk/client-sesv2";
import { env } from "@/lib/env";

export type EmailAttachment = { filename: string; contentType: string; content: Buffer };

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /**
   * Overrides the default no-reply Reply-To. Used when a person should be able to answer, such as
   * a contact-form message going to the owner's inbox.
   */
  replyTo?: string;
  /**
   * Overrides the default sender's display name and address, for mail that should read as coming
   * from somewhere other than orders@. The address must be on the same domain as SES_FROM_EMAIL,
   * otherwise it is ignored and the default sender is used.
   */
  from?: { name: string; address: string };
  attachments?: EmailAttachment[];
};

export type SendEmail = (message: EmailMessage) => Promise<void>;

/**
 * The address replies are pointed at: `no-reply@` on the sender's own domain, taken from
 * SES_FROM_EMAIL ("orders@wearmonmon.com" or "Mon Mon <orders@wearmonmon.com>"). Customers reach
 * the store only through the /contact form (src/lib/support), so replies must not land in the
 * sending mailbox. Null when the sender has no readable domain (then no Reply-To is set).
 */
export function noReplyAddress(from: string): string | null {
  const match = /@([a-z0-9][a-z0-9.-]*\.[a-z]{2,})>?\s*$/i.exec(from.trim());
  return match ? `no-reply@${match[1].toLowerCase()}` : null;
}

/** A value that goes into a header: no CR, LF or other control characters, so it can never start a new header. */
export function cleanHeaderValue(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** The domain part of a sender such as "Mon Mon <orders@wearmonmon.com>", lowercased. */
function senderDomain(from: string): string | null {
  return noReplyAddress(from)?.slice("no-reply@".length) ?? null;
}

/**
 * The From value for a message: the override as `"Name <address>"` when its address is a plain
 * address on the default sender's domain, otherwise the default. The name loses quotes,
 * backslashes, angle brackets, commas and semicolons; a non-ASCII name is RFC 2047 encoded.
 */
function resolveFrom(override: EmailMessage["from"], defaultFrom: string): string {
  if (!override) return defaultFrom;
  const address = cleanHeaderValue(override.address).toLowerCase();
  const match = /^[a-z0-9._+-]+@([a-z0-9][a-z0-9.-]*\.[a-z]{2,})$/.exec(address);
  if (!match || match[1] !== senderDomain(defaultFrom)) return defaultFrom;
  const name = cleanHeaderValue(override.name.replace(/["\\<>,;]/g, ""));
  if (!name) return address;
  const shown = /^[\x20-\x7E]*$/.test(name) ? name : `=?UTF-8?B?${Buffer.from(name, "utf8").toString("base64")}?=`;
  return `${shown} <${address}>`;
}

/** An attachment name: header-safe and without quotes or path separators. */
function cleanFilename(value: string): string {
  return cleanHeaderValue(value).replace(/["\\/]/g, "_") || "attachment";
}

/**
 * The SES request for one message. SES's "simple" content builds the MIME message itself (it
 * base64-encodes attachments and RFC 2047-encodes a non-ASCII subject), so the job here is to strip
 * CR/LF and other control characters from every value that ends up in a header.
 */
export function buildSesInput(message: EmailMessage, from: string): SendEmailCommandInput {
  const replyTo = message.replyTo ? cleanHeaderValue(message.replyTo) : noReplyAddress(from);
  return {
    FromEmailAddress: resolveFrom(message.from, from),
    ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
    Destination: { ToAddresses: [cleanHeaderValue(message.to)] },
    Content: {
      Simple: {
        Subject: { Data: cleanHeaderValue(message.subject), Charset: "UTF-8" },
        Body: {
          Html: { Data: message.html, Charset: "UTF-8" },
          Text: { Data: message.text, Charset: "UTF-8" },
        },
        ...(message.attachments?.length
          ? {
              Attachments: message.attachments.map((attachment) => ({
                FileName: cleanFilename(attachment.filename),
                ContentType: cleanHeaderValue(attachment.contentType),
                ContentDisposition: "ATTACHMENT" as const,
                ContentTransferEncoding: "BASE64" as const,
                RawContent: attachment.content,
              })),
            }
          : {}),
      },
    },
  };
}

/**
 * Real SES sending happens in a production build of a deployed stage. A production build run
 * locally (`next start`, CI's e2e job) has APP_STAGE unset, which means development, and only logs.
 */
function sendsForReal(): boolean {
  const stage = process.env.APP_STAGE;
  return process.env.NODE_ENV === "production" && Boolean(stage) && stage !== "development";
}

/**
 * Sends one email. In a deployed stage this goes through SES from `SES_FROM_EMAIL`;
 * everywhere else (local dev, tests) there is no SES, so the message is logged (attachments as
 * a count and sizes only).
 * Throws when SES rejects it so callers can retry.
 */
export const sendEmail: SendEmail = async (message) => {
  if (!sendsForReal()) {
    const files = message.attachments?.length
      ? ` attachments=${message.attachments.length} (${message.attachments.map((a) => a.content.length).join(", ")} bytes)`
      : "";
    const sender = message.from ? ` from=${resolveFrom(message.from, env().SES_FROM_EMAIL)}` : "";
    const reply = message.replyTo ? ` reply-to=${cleanHeaderValue(message.replyTo)}` : "";
    console.info(
      `[email] (not sent outside deployed stages) to=${message.to}${sender}${reply} subject=${cleanHeaderValue(message.subject)}${files}\n${message.text}`,
    );
    return;
  }

  // Loaded lazily so dev and tests never touch the AWS SDK.
  const { SESv2Client, SendEmailCommand } = await import("@aws-sdk/client-sesv2");
  const client = new SESv2Client({});
  await client.send(new SendEmailCommand(buildSesInput(message, env().SES_FROM_EMAIL)));
};
