// The retry queue for newsletter requests Klaviyo did not accept. Used by the site and by the
// scheduled job (src/jobs/expire-holds.ts), so no "server-only" or "@/" imports here.
import { and, asc, count, eq, lt, lte } from "drizzle-orm";
import type { Db } from "../db"; // type only: erased, so "server-only" is never loaded
import { klaviyoOutbox } from "../db/schema";
import { reportError } from "../monitoring";
import { KlaviyoError, type NewsletterClient, type NewsletterSource } from "./klaviyo";

export const MAX_ATTEMPTS = 10;
const BATCH_SIZE = 50;

export type OutboxItem = { email: string; action: "subscribe" | "unsubscribe"; source: NewsletterSource };

/**
 * Minutes to wait after the Nth failed try: 1, 2, 4, 8, 16, 32, then an hour. This is the earliest
 * next try. The job only looks every 15 minutes (src/jobs/schedule.ts), so a try happens at the first
 * run after this wait: the short waits all become one interval, and a 60-minute wait becomes 75.
 */
export function backoffMinutes(attempts: number): number {
  return Math.min(2 ** (attempts - 1), 60);
}

function retryAt(attempts: number): Date {
  return new Date(Date.now() + backoffMinutes(attempts) * 60_000);
}

export function describeFailure(error: unknown): string {
  return error instanceof KlaviyoError ? (error.status === 0 ? "no answer" : `HTTP ${error.status}`) : "unexpected error";
}

export async function enqueue(db: Db, item: OutboxItem, error?: unknown): Promise<void> {
  await db.insert(klaviyoOutbox).values({
    ...item,
    attempts: error ? 1 : 0,
    lastError: error ? describeFailure(error) : null,
    nextAttemptAt: retryAt(1),
  });
}

export async function countWaiting(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(klaviyoOutbox);
  return row.n;
}

export type OutboxResult = { sent: number; retryLater: number; gaveUp: number };

/**
 * Tries every request whose time has come. Accepted ones are deleted. A temporary failure is tried
 * again later with a growing wait. A permanent refusal, or the 10th failed try, is reported once
 * (the status only, never the address) and the row is kept for a person to look at.
 */
export async function processOutbox(
  db: Db,
  client: NewsletterClient,
  /** Epoch ms. Once passed, no new request is started; the rest wait for the next run. */
  deadline?: number,
): Promise<OutboxResult> {
  const due = await db
    .select()
    .from(klaviyoOutbox)
    .where(and(lt(klaviyoOutbox.attempts, MAX_ATTEMPTS), lte(klaviyoOutbox.nextAttemptAt, new Date())))
    .orderBy(asc(klaviyoOutbox.id))
    .limit(BATCH_SIZE);

  const result: OutboxResult = { sent: 0, retryLater: 0, gaveUp: 0 };
  for (const row of due) {
    if (deadline !== undefined && Date.now() >= deadline) break;
    try {
      if (row.action === "subscribe") await client.subscribe(row.email, row.source as NewsletterSource);
      else await client.unsubscribe(row.email);
      await db.delete(klaviyoOutbox).where(eq(klaviyoOutbox.id, row.id));
      result.sent += 1;
    } catch (error) {
      const permanent = error instanceof KlaviyoError && !error.retryable;
      const attempts = permanent ? MAX_ATTEMPTS : row.attempts + 1;
      await db
        .update(klaviyoOutbox)
        .set({
          attempts,
          lastError: describeFailure(error),
          nextAttemptAt: retryAt(attempts),
        })
        .where(eq(klaviyoOutbox.id, row.id));
      if (attempts >= MAX_ATTEMPTS) {
        reportError(error, { label: `Klaviyo ${row.action} request ${row.id} gave up (${describeFailure(error)})` });
        result.gaveUp += 1;
      } else {
        result.retryLater += 1;
      }
    }
  }
  return result;
}
