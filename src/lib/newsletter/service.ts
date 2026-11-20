import "server-only";
import { env } from "@/lib/env";
import type { Db } from "@/lib/db";
import { reportError } from "@/lib/monitoring";
import { createKlaviyoClient, KlaviyoError, type NewsletterClient, type NewsletterSource } from "./klaviyo";
import { enqueue } from "./outbox";

/** The Klaviyo client, or null when the key or list id is not set (local development): calls are then only logged. */
export function getNewsletterClient(): NewsletterClient | null {
  const { KLAVIYO_PRIVATE_KEY: apiKey, KLAVIYO_LIST_ID: listId } = env();
  return apiKey && listId ? createKlaviyoClient({ apiKey, listId }) : null;
}

/**
 * sent: Klaviyo accepted it. queued: Klaviyo is down, the retry job will send it.
 * logged: no Klaviyo key here (local dev). rejected: Klaviyo refused it for good (reported, not retried).
 */
export type NewsletterOutcome = "sent" | "queued" | "logged" | "rejected";

/**
 * Sends a subscribe or unsubscribe to Klaviyo, the only place the list is kept. If Klaviyo can't be
 * reached, the request is saved in the retry queue instead; callers treat every outcome as success
 * (the visitor never sees a Klaviyo problem). Only a database failure while queueing throws.
 */
export async function sendToKlaviyo(
  db: Db,
  item: { email: string; action: "subscribe" | "unsubscribe"; source: NewsletterSource },
  client: NewsletterClient | null = getNewsletterClient(),
): Promise<NewsletterOutcome> {
  if (!client) {
    console.info(`[newsletter] (not sent: no Klaviyo key here) ${item.action} source=${item.source}`);
    return "logged";
  }
  try {
    if (item.action === "subscribe") await client.subscribe(item.email, item.source);
    else await client.unsubscribe(item.email);
    return "sent";
  } catch (error) {
    if (error instanceof KlaviyoError && !error.retryable) {
      reportError(error, { label: `Klaviyo refused a ${item.action} (${error.status})` });
      return "rejected";
    }
    await enqueue(db, item, error);
    return "queued";
  }
}

export const subscribe = (db: Db, email: string, source: NewsletterSource) =>
  sendToKlaviyo(db, { email, action: "subscribe", source });

export const unsubscribe = (db: Db, email: string) =>
  sendToKlaviyo(db, { email, action: "unsubscribe", source: "Admin removal" });
