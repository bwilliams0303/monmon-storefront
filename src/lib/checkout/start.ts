import "server-only";
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import type { CartLine } from "@/lib/cart/cookie";
import { cartDiscountLines, getCartDetail } from "@/lib/cart/queries";
import type { Db } from "@/lib/db";
import type { AppStage } from "@/lib/stage";
import {
  codeReachesNothing,
  discountOffCents,
  DISCOUNT_SALE_MESSAGE,
  reachesSomeLines,
} from "@/lib/discounts/sale";
import { DISCOUNT_INVALID_MESSAGE } from "@/lib/discounts/code";
import { validateDiscountCode } from "@/lib/discounts/validate";
import { reportError } from "@/lib/monitoring";
import {
  type DiscountReservation,
  type HoldClient,
  releaseHoldsByIds,
  releaseHoldsBySession,
  reserveStock,
  stampHolds,
  type StockProblem,
} from "./holds";
import { buildSessionParams, discountLinesOf } from "./session-params";
import { COUPON_METADATA } from "./stripe-metadata.ts";

/** The slice of the Stripe client checkout uses (easy to fake in tests). */
export type CheckoutStripe = {
  checkout: {
    sessions: Pick<Stripe.Checkout.SessionResource, "create" | "retrieve" | "expire">;
  };
  /** Only used for a cart with sale items and a code, which needs a one-off coupon (see session-params.ts). */
  coupons: Pick<Stripe["coupons"], "create" | "del">;
};

export type StartCheckoutResult =
  | { ok: true; url: string; sessionId: string }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "stock"; problems: StockProblem[] }
  | { ok: false; reason: "limit" }
  /** The discount code in the cart is no longer valid; nothing was held or created. */
  | { ok: false; reason: "discount"; message: string }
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
    /**
     * The code applied in the cart. It is checked again here, for this exact customer, before any
     * stock is held: signing out, a used-up code or an expiry since the Apply click all stop
     * checkout (rather than quietly charging full price).
     */
    discountCode?: string;
  },
): Promise<StartCheckoutResult> {
  if (cart.length === 0) return { ok: false, reason: "empty" };

  let discount: Parameters<typeof buildSessionParams>[0]["discount"];
  let codeText = "Discount";
  let reservation: DiscountReservation | undefined;
  if (deps.discountCode) {
    // The cart as it is now: a code does nothing on an all-sale cart, and says so rather than
    // quietly charging a different amount than the shopper saw.
    const lines = cartDiscountLines((await getCartDetail(cart, deps.db)).lines);
    const check = await validateDiscountCode(deps.db, deps.discountCode, {
      customerId: deps.customer?.id ?? null,
      lines,
    });
    if (!check.ok) return { ok: false, reason: "discount", message: check.message };
    codeText = check.discount.code;
    // A guest only gets this far with a promo code when it is a sitewide sale code
    // (src/lib/discounts/guest-codes.ts). Guests have no once-only use to reserve, and a shared
    // "guest" reservation would let only one guest check out with the code at a time.
    const guestSaleCode = check.discount.kind === "promo" && !deps.customer;
    reservation = guestSaleCode
      ? undefined
      : { id: check.discount.id, kind: check.discount.kind, customerId: deps.customer?.id ?? null };
    discount = {
      id: check.discount.id,
      kind: check.discount.kind,
      promotionCodeId: check.discount.stripePromotionCodeId,
      percentOff: check.discount.percentOff,
      amountOffCents: check.discount.amountOffCents,
    };
  }

  const reserved = await reserveStock(
    cart,
    deps.db,
    deps.client,
    reservation,
  );
  if (!reserved.ok && "limited" in reserved) return { ok: false, reason: "limit" };
  // A second checkout holding the same once-only use: the same generic message as any unusable code.
  if (!reserved.ok && "discountTaken" in reserved) {
    return { ok: false, reason: "discount", message: DISCOUNT_INVALID_MESSAGE };
  }
  if (!reserved.ok) return { ok: false, reason: "stock", problems: reserved.problems };

  const holdIds = reserved.holds.map((hold) => hold.id);
  // The held items are what will be charged. If a price went on sale since the check above and the
  // code now reaches nothing, stop here (before Stripe) the same way.
  const discountLines = discountLinesOf(reserved.items);
  if (discount && codeReachesNothing(discountLines, discount.kind)) {
    await releaseHoldsByIds(holdIds, deps.db);
    return { ok: false, reason: "discount", message: DISCOUNT_SALE_MESSAGE };
  }
  // Hold ids are local database ids, and local development, test databases and staging share
  // one Stripe sandbox, so two databases can have the same ids with different carts. One random
  // id per attempt keeps the key unique everywhere; Stripe's own network retries reuse it.
  const attemptId = randomUUID();
  let sessionId: string | undefined;
  let couponId: string | undefined;
  try {
    if (discount && reachesSomeLines(discountLines, discount.kind)) {
      // The cart has sale items, which the code must not touch, so a Stripe promotion code (which
      // takes money off every line) won't do. Make a one-off coupon worth exactly what the cart shows.
      const offCents = discountOffCents(discountLines, discount);
      if (offCents > 0) {
        const coupon = await deps.stripe.coupons.create(
          {
            amount_off: offCents,
            currency: "usd",
            duration: "once",
            max_redemptions: 1,
            name: codeText,
            metadata: { [COUPON_METADATA.discountCodeId]: String(discount.id) },
          },
          { idempotencyKey: `checkout-${attemptId}-coupon` },
        );
        couponId = coupon.id;
        discount = { ...discount, couponId };
      } else {
        discount = undefined; // rounds to nothing off: nothing to charge differently
      }
    }
    const session = await deps.stripe.checkout.sessions.create(
      buildSessionParams({
        items: reserved.items,
        holdIds,
        baseUrl: deps.baseUrl,
        stage: deps.stage,
        customer: deps.customer,
        discount,
      }),
      { idempotencyKey: `checkout-${attemptId}-holds-${holdIds.join("-")}` },
    );
    sessionId = session.id;
    if (!session.url) throw new Error("Stripe returned no checkout URL");
    await stampHolds(holdIds, session.id, deps.db);
    return { ok: true, url: session.url, sessionId: session.id };
  } catch (error) {
    reportError(error, { label: "Checkout session creation failed" });
    try {
      if (sessionId) await deps.stripe.checkout.sessions.expire(sessionId);
    } catch {
      // Best effort: the scheduled job (src/jobs/expire-holds.ts, every 15 minutes) also expires sessions whose hold lapsed.
    }
    // A coupon made for a session that never opened is of no use to anyone.
    if (couponId) await deps.stripe.coupons.del(couponId).catch(() => undefined);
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
    reportError(error, { label: "Could not abandon checkout session" });
    return "unknown";
  }
}
