import { z } from "zod";
import { isContactTopic, LIMITS, type ContactTopic } from "./constants";

export type ContactField = "email" | "name" | "topic" | "order" | "subject" | "message" | "photos";

export type ContactValues = {
  email: string;
  name: string;
  topic: string;
  order: string;
  subject: string;
  message: string;
};

export const EMPTY_VALUES: ContactValues = { email: "", name: "", topic: "", order: "", subject: "", message: "" };

/** C0/C1 controls, DEL and the Unicode line/paragraph separators. */
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;
// Same, but keeps \t (\u0009) and \n (\u000A).
const CONTROL_CHARS_KEEP_BREAKS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029]/g;

/** One line of text for an email header or a name: controls (including CR and LF) become spaces. */
export function singleLine(value: string): string {
  return value.replace(CONTROL_CHARS, " ").replace(/ {2,}/g, " ").trim();
}

/** The message body: LF line endings, no control characters except \n and \t. */
export function cleanMessage(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS_KEEP_BREAKS, "").trim();
}

/** "MM-1497", "mm 1497" or "#1497" becomes "MM-1497"; null when it isn't an order number. */
export function normalizeOrderNumber(value: string): string | null {
  const match = new RegExp(`^(?:MM[-\\s]?|#)?(\\d{1,${LIMITS.orderDigitsMax}})$`, "i").exec(value.trim());
  if (!match) return null;
  return `MM-${match[1].replace(/^0+(?=\d)/, "")}`;
}

/** What the page may prefill from the query string. Anything invalid is dropped, never echoed. */
export function prefillFromQuery(query: { order?: unknown; topic?: unknown }): {
  order: string;
  topic: string;
} {
  const order = typeof query.order === "string" ? (normalizeOrderNumber(query.order) ?? "") : "";
  const topic = isContactTopic(query.topic) ? query.topic : "";
  return { order, topic };
}

export type ParsedContact = {
  email: string;
  name: string;
  topic: ContactTopic;
  order: string;
  subject: string;
  message: string;
};

const emailSchema = z.string().trim().toLowerCase().max(LIMITS.emailMax).pipe(z.email());

/** Validates the text fields. `raw` are the strings as typed, which the form keeps for a retry. */
export function parseContactFields(
  raw: ContactValues,
): { ok: true; data: ParsedContact } | { ok: false; errors: Partial<Record<ContactField, string>> } {
  const errors: Partial<Record<ContactField, string>> = {};

  const email = emailSchema.safeParse(raw.email);
  if (!email.success) errors.email = "Enter your email address like name@example.com, so we can reply.";

  const name = singleLine(raw.name);
  if (name.length > LIMITS.nameMax) errors.name = `Your name can be at most ${LIMITS.nameMax} characters.`;

  if (!isContactTopic(raw.topic)) errors.topic = "Choose what your message is about.";

  let order = "";
  if (raw.order.trim() !== "") {
    const normalized = normalizeOrderNumber(raw.order);
    if (normalized) order = normalized;
    else errors.order = "Enter an order number like MM-1497, or leave it blank.";
  }

  const subject = singleLine(raw.subject);
  if (subject.length < LIMITS.subjectMin || subject.length > LIMITS.subjectMax) {
    errors.subject = `Write a subject of ${LIMITS.subjectMin} to ${LIMITS.subjectMax} characters.`;
  }

  const message = cleanMessage(raw.message);
  if (message.length < LIMITS.messageMin) {
    errors.message = `Tell us a little more (at least ${LIMITS.messageMin} characters).`;
  } else if (message.length > LIMITS.messageMax) {
    errors.message = `Your message can be at most ${LIMITS.messageMax} characters.`;
  }

  if (Object.keys(errors).length > 0 || !email.success || !isContactTopic(raw.topic)) {
    return { ok: false, errors };
  }
  return { ok: true, data: { email: email.data, name, topic: raw.topic, order, subject, message } };
}
