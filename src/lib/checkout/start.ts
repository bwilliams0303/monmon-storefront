import "server-only";
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import type { CartLine } from "@/lib/cart/cookie";
import type { Db } from "@/lib/db";
import type { AppStage } from "@/lib/stage";
import {
  type HoldClient,
  releaseHoldsByIds,
  releaseHoldsBySession,
  reserveStock,
  stampHolds,
  type StockProblem,
} from "./holds";
import { buildSessionParams } from "./session-params";

/** The slice of the Stripe client checkout uses (easy to fake in tests). */
export type CheckoutStripe = {
  checkout: {
    sessions: Pick<Stripe.Checkout.SessionResource, "create" | "retrieve" | "expire">;
  };
};

export type StartCheckoutResult =
  | { ok: true; url: string; sessionId: string }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "stock"; problems: StockProblem[] }
  | { ok: false; reason: "limit" }
  | { ok: false; reason: "payment" };

/**
 * Cart -> stock holds -> Stripe Checkout Session -> holds stamped with the
 * session id. If anything after the holds fails, the holds are released so
 * stock is not stuck for 15 minutes.
 */
export async function startCheckout(
  cart: readonly CartLine[],
  deps: {
    db: Db;
    stripe: CheckoutStripe;
    baseUrl: string;
    stage: AppStage;
    /** Set when the shopper is signed in (guests check out without it). */
    customer?: { id: number; email: string };
    /** Who is checking out, for the per-client cap on held stock. Omit for no cap. */
    client?: HoldClient;
  },
): Promise<StartCheckoutResult> {
  if (cart.length === 0) return { ok: false, reason: "empty" };

  const reserved = await reserveStock(cart, deps.db, deps.client);
  if (!reserved.ok && "limited" in reserved) return { ok: false, reason: "limit" };
  if (!reserved.ok) return { ok: false, reason: "stock", problems: reserved.problems };

  const holdIds = reserved.holds.map((hold) => hold.id);
  // Hold ids are local database ids, and local development, test databases and staging share
  // one Stripe sandbox, so two databases can have the same ids with different carts. One random
  // id per attempt keeps the key unique everywhere; Stripe's own network retries reuse it.
  const attemptId = randomUUID();
  let sessionId: string | undefined;
  try {
    const session = await deps.stripe.checkout.sessions.create(
      buildSessionParams({
        items: reserved.items,
        holdIds,
        baseUrl: deps.baseUrl,
        stage: deps.stage,
        customer: deps.customer,
      }),
      { idempotencyKey: `checkout-${attemptId}-holds-${holdIds.join("-")}` },
    );
    sessionId = session.id;
    if (!session.url) throw new Error("Stripe returned no checkout URL");
    await stampHolds(holdIds, session.id, deps.db);
    return { ok: true, url: session.url, sessionId: session.id };
  } catch (error) {
    console.error(
      "Checkout session creation failed:",
      error instanceof Error ? error.message : error,
    );
    try {
      if (sessionId) await deps.stripe.checkout.sessions.expire(sessionId);
    } catch {
      // Best effort: the Phase 5 job also expires sessions whose hold lapsed.
    }
    await releaseHoldsByIds(holdIds, deps.db);
    return { ok: false, reason: "payment" };
  }
}

/**
 * Abandons a Checkout Session we created: expires it at Stripe and frees its
 * holds right away. A session that is already complete is left alone (the
 * payment webhook owns it). Returns what state the session was in.
 */
export async function abandonCheckoutSession(
  sessionId: string,
  deps: { db: Db; stripe: CheckoutStripe },
): Promise<"released" | "complete" | "unknown"> {
  try {
    const session = await deps.stripe.checkout.sessions.retrieve(sessionId);
    if (session.status === "complete") return "complete";
    if (session.status === "open") {
      await deps.stripe.checkout.sessions.expire(sessionId);
    }
    await releaseHoldsBySession(sessionId, deps.db);
    return "released";
  } catch (error) {
    console.error(
      "Could not abandon checkout session:",
      error instanceof Error ? error.message : error,
    );
    return "unknown";
  }
}
