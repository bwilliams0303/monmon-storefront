"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { authConfig } from "@/lib/auth/config";
import { upsertRequestCustomer } from "@/lib/auth/request-customer";
import { getSession } from "@/lib/auth/dal";
import { clearDiscountCode, readCart, readDiscountCode, writeCart } from "@/lib/cart/store";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { logSecurityEvent, reportError } from "@/lib/monitoring";
import { siteUrl } from "@/lib/site";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { consumeRateLimit, hashRateLimitKey, waitText } from "@/lib/rate-limit";
import { CHECKOUT_START_LIMIT } from "@/lib/rate-limit/limits";
import { getStripe } from "@/lib/stripe";
import { isAdminSession } from "@/lib/auth/session";
import { checkoutAllowedFor } from "./access";
import { isKnownCheckoutSession, mayLookUpCheckoutSession } from "./known-session";
import {
  clearPendingSessionId,
  parseSessionId,
  readPendingSessionId,
  writePendingSessionId,
} from "./pending";
import { abandonCheckoutSession, startCheckout } from "./start";

export type CheckoutState = { error: string | null };

/**
 * The Checkout button. Takes no input at all: the cart cookie (variant ids and
 * quantities) is read on the server and everything else comes from the database.
 */
export async function checkoutAction(): Promise<CheckoutState> {
  // The real guard while the store is closed (see isStoreClosed). Only admins get through, so the
  // owner can make a test purchase. It runs before the cart is read, the rate limit is spent, or
  // any stock hold or Stripe session is created. getSession is cached, so reading it here is the
  // same read the signed-in prefill below uses.
  const session = await getSession();
  if (!checkoutAllowedFor(session)) {
    return {
      error:
        "Checkout isn't open yet. We're opening soon and can't take orders right now. Nothing was charged.",
    };
  }

  const cart = await readCart();
  if (cart.length === 0) redirect("/cart");

  const db = getDb();

  // Each start holds stock for 15 minutes, so a per-IP cap stops fresh-cookie hold griefing.
  // Checked before anything is created: a limited request takes no holds at all.
  const ip = await getClientIp();
  const limit = await consumeRateLimit(db, `checkout:${ip}`, CHECKOUT_START_LIMIT);
  if (!limit.allowed) {
    return {
      error: `Too many checkout attempts. Your cart is saved; please try again in ${waitText(limit.retryAfterSeconds)}.`,
    };
  }

  const stripe = getStripe();

  // Clicking Checkout twice (or coming back from Stripe) must not leave the
  // earlier holds counting against this shopper.
  const previous = await readPendingSessionId();
  // The cookie is client-controlled: only a session id this store issued is ever sent to Stripe.
  if (previous && (await isKnownCheckoutSession(db, previous))) {
    await abandonCheckoutSession(previous, { db, stripe });
  }

  // Signed in: prefill the email and tie the order to the account. Guests are fine too.
  const customer = session
    ? await upsertRequestCustomer(db, session, authConfig().adminEmails)
    : undefined;

  const holdKeyHash = hashRateLimitKey(`checkout-hold:${ip}`, env().PASSWORD_RESET_SECRET);
  const result = await startCheckout(cart, {
    db,
    stripe,
    baseUrl: siteUrl(),
    stage: env().APP_STAGE,
    customer: customer ? { id: customer.id, email: customer.email } : undefined,
    discountCode: await readDiscountCode(),
    // Each hold records who made it, so one client can't hold the whole shop (reserveStock).
    client: {
      keyHash: holdKeyHash,
      exempt: session !== null && isAdminSession(session, authConfig().adminEmails),
    },
  });

  if (result.ok) {
    await writePendingSessionId(result.sessionId);
    redirect(result.url);
  }
  if (result.reason === "stock") redirect("/cart?notice=stock");
  if (result.reason === "empty") redirect("/cart");
  if (result.reason === "discount") {
    // Take the code off the cart and say so, so nobody pays full price without knowing.
    await clearDiscountCode();
    refresh();
    return {
      error: `${result.message} We took it off your cart and nothing was charged. Check your cart, then press Checkout again to continue without it.`,
    };
  }
  if (result.reason === "limit") {
    logSecurityEvent({ event: "checkout_hold_limited", clientHash: holdKeyHash });
    return {
      error:
        "You already have a lot of items on hold. Your cart is saved; please try again in a few minutes, or remove some items and try again.",
    };
  }
  return {
    error:
      "We couldn't start checkout right now. Your cart is saved and nothing was charged. Please try again in a moment.",
  };
}

/**
 * Called by the success page. Clears the cart, the applied discount code and the pending-session cookie,
 * but only when this browser started that session and Stripe says it is
 * complete. Never creates orders and never touches stock (the webhook does).
 */
export async function finishCheckoutAction(rawSessionId: string): Promise<void> {
  const sessionId = parseSessionId(rawSessionId);
  if (!sessionId || sessionId !== (await readPendingSessionId())) return;
  // The cookie is client-controlled, so only a session id we issued, and only a few times, reaches Stripe.
  if (!(await mayLookUpCheckoutSession(sessionId))) return;

  try {
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (session.status !== "complete") return;
  } catch (error) {
    reportError(error, { label: `Finish checkout: could not read Stripe session ${sessionId}` });
    return;
  }
  await writeCart([]);
  // The code was spent with the order; keeping it would only show an "already used" warning on the next cart.
  await clearDiscountCode();
  await clearPendingSessionId();
  refresh();
}
