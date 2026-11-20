import "server-only";
import { eq } from "drizzle-orm";
import { getDb, orders, stockHolds, type Db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { CHECKOUT_LOOKUP_LIMIT } from "@/lib/rate-limit/limits";

/** Did this store create (or take payment for) this Checkout Session? Only our own database says yes. */
export async function isKnownCheckoutSession(db: Db, sessionId: string): Promise<boolean> {
  const [hold] = await db
    .select({ id: stockHolds.id })
    .from(stockHolds)
    .where(eq(stockHolds.stripeCheckoutSessionId, sessionId))
    .limit(1);
  if (hold) return true;
  const [order] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.stripeCheckoutSessionId, sessionId))
    .limit(1);
  return Boolean(order);
}

/**
 * Gate in front of every Stripe lookup that a visitor can trigger with a session id (success page,
 * finishing checkout, the back-from-Stripe route). A well-formed id we never issued is refused
 * without contacting Stripe or spending a rate-limit slot, and a known id is limited per client IP,
 * so nobody can burn the Stripe API quota with made-up or repeated ids.
 */
export async function mayLookUpCheckoutSession(sessionId: string): Promise<boolean> {
  const db = getDb();
  if (!(await isKnownCheckoutSession(db, sessionId))) return false;
  const limit = await consumeRateLimit(db, `checkout-lookup:${await getClientIp()}`, CHECKOUT_LOOKUP_LIMIT);
  return limit.allowed;
}
