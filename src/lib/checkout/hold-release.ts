// Shared by checkout (src/lib/checkout), the webhook (src/lib/orders) and the minute job (src/jobs).
// The job runs in its own Lambda and cannot load "server-only" modules, so this file stays free of
// "@/" imports and "server-only": relative imports with explicit .ts, and a type-only import of Db.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db"; // type only: erased, so "server-only" is never loaded
import { stockHolds } from "../db/schema.ts";

/**
 * Frees the stock held for one Checkout Session. Only touches holds that are still active, so holds
 * that were already released or converted into an order are left alone. Accepts a Db or the `tx` of
 * a transaction, so it can run inside one.
 */
export async function releaseHoldsBySession(
  stripeCheckoutSessionId: string,
  db: Pick<Db, "update">,
): Promise<void> {
  await db
    .update(stockHolds)
    .set({ status: "released" })
    .where(
      and(
        eq(stockHolds.stripeCheckoutSessionId, stripeCheckoutSessionId),
        eq(stockHolds.status, "active"),
      ),
    );
}
