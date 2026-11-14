// Deletes rows that are clearly dead, so these tables don't grow forever. Part of the scheduled job
// (src/jobs/expire-holds.ts), which runs it in the first run of each hour. Same import rules as that file: no
// "server-only" modules, relative imports only.
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../lib/db"; // type only: erased, so "server-only" is never loaded
import { klaviyoOutbox, passwordResetCodes, stockHolds } from "../lib/db/schema";
import { MAX_ATTEMPTS } from "../lib/newsletter/outbox";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dead stock holds and password-reset codes go after this long. Nothing reads them by then. */
export const DEAD_ROW_DAYS = 30;
/**
 * A newsletter request that gave up stays this long, because /admin/subscribers shows these for a
 * person to look at (and re-send by hand), and a month is too short to be sure it was seen.
 */
export const GAVE_UP_OUTBOX_DAYS = 90;
/** Most rows deleted from one table per run, so a first run on a big backlog stays short. */
export const CLEANUP_BATCH_SIZE = 1000;

export type CleanupResult = {
  stockHolds: number;
  passwordResetCodes: number;
  klaviyoOutbox: number;
};

/**
 * What is deleted (each table in batches of CLEANUP_BATCH_SIZE, oldest first, so a backlog clears over
 * several hours):
 * - stock_holds: released holds, and holds that lapsed without ever getting a Checkout Session id
 *   (a start that died before Stripe), once DEAD_ROW_DAYS old. Active holds that DO have a session
 *   are never touched here, and converted holds stay as the record of what each order held. Only
 *   unexpired active holds count toward stock, and nothing has a foreign key to a hold.
 * - password_reset_codes: codes that expired DEAD_ROW_DAYS ago (used ones expired by then too). The
 *   per-email rate limit only looks back an hour.
 * - klaviyo_outbox: requests that gave up (MAX_ATTEMPTS failed tries), once GAVE_UP_OUTBOX_DAYS old.
 *   Rows still being retried are never deleted.
 * The unused newsletter_signups table is left alone on purpose.
 */
export async function cleanupDeadRows(db: Db, now: Date = new Date()): Promise<CleanupResult> {
  const cutoff = new Date(now.getTime() - DEAD_ROW_DAYS * DAY_MS);
  const outboxCutoff = new Date(now.getTime() - GAVE_UP_OUTBOX_DAYS * DAY_MS);

  const holdIds = await db
    .select({ id: stockHolds.id })
    .from(stockHolds)
    .where(
      and(
        lt(stockHolds.createdAt, cutoff),
        or(
          eq(stockHolds.status, "released"),
          and(
            eq(stockHolds.status, "active"),
            isNull(stockHolds.stripeCheckoutSessionId),
            lt(stockHolds.expiresAt, cutoff),
          ),
        ),
      ),
    )
    .orderBy(stockHolds.id)
    .limit(CLEANUP_BATCH_SIZE);

  const codeIds = await db
    .select({ id: passwordResetCodes.id })
    .from(passwordResetCodes)
    .where(lt(passwordResetCodes.expiresAt, cutoff))
    .orderBy(passwordResetCodes.id)
    .limit(CLEANUP_BATCH_SIZE);

  const outboxIds = await db
    .select({ id: klaviyoOutbox.id })
    .from(klaviyoOutbox)
    .where(and(sql`${klaviyoOutbox.attempts} >= ${MAX_ATTEMPTS}`, lt(klaviyoOutbox.createdAt, outboxCutoff)))
    .orderBy(klaviyoOutbox.id)
    .limit(CLEANUP_BATCH_SIZE);

  const result: CleanupResult = { stockHolds: 0, passwordResetCodes: 0, klaviyoOutbox: 0 };
  if (holdIds.length > 0) {
    const gone = await db
      .delete(stockHolds)
      .where(inArray(stockHolds.id, holdIds.map((row) => row.id)))
      .returning({ id: stockHolds.id });
    result.stockHolds = gone.length;
  }
  if (codeIds.length > 0) {
    const gone = await db
      .delete(passwordResetCodes)
      .where(inArray(passwordResetCodes.id, codeIds.map((row) => row.id)))
      .returning({ id: passwordResetCodes.id });
    result.passwordResetCodes = gone.length;
  }
  if (outboxIds.length > 0) {
    const gone = await db
      .delete(klaviyoOutbox)
      .where(inArray(klaviyoOutbox.id, outboxIds.map((row) => row.id)))
      .returning({ id: klaviyoOutbox.id });
    result.klaviyoOutbox = gone.length;
  }
  return result;
}
