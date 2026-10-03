"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { authConfig } from "@/lib/auth/config";
import { upsertCustomer } from "@/lib/auth/customer";
import { getSession } from "@/lib/auth/dal";
import { writeCart, readCart } from "@/lib/cart/store";
import { getDb } from "@/lib/db";
import { siteUrl } from "@/lib/site";
import { getStripe } from "@/lib/stripe";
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
  const cart = await readCart();
  if (cart.length === 0) redirect("/cart");

  const db = getDb();
  const stripe = getStripe();

  // Clicking Checkout twice (or coming back from Stripe) must not leave the
  // earlier holds counting against this shopper.
  const previous = await readPendingSessionId();
  if (previous) await abandonCheckoutSession(previous, { db, stripe });

  // Signed in: prefill the email and tie the order to the account. Guests are fine too.
  const session = await getSession();
  const customer = session
    ? await upsertCustomer(db, session, authConfig().adminEmails)
    : undefined;

  const result = await startCheckout(cart, {
    db,
    stripe,
    baseUrl: siteUrl(),
    customer: customer ? { id: customer.id, email: customer.email } : undefined,
  });

  if (result.ok) {
    await writePendingSessionId(result.sessionId);
    redirect(result.url);
  }
  if (result.reason === "stock") redirect("/cart?notice=stock");
  if (result.reason === "empty") redirect("/cart");
  return {
    error:
      "We couldn't start checkout right now. Your cart is saved and nothing was charged. Please try again in a moment.",
  };
}

/**
 * Called by the success page. Clears the cart and the pending-session cookie,
 * but only when this browser started that session and Stripe says it is
 * complete. Never creates orders and never touches stock (the webhook does).
 */
export async function finishCheckoutAction(rawSessionId: string): Promise<void> {
  const sessionId = parseSessionId(rawSessionId);
  if (!sessionId || sessionId !== (await readPendingSessionId())) return;

  try {
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (session.status !== "complete") return;
  } catch {
    return;
  }
  await writeCart([]);
  await clearPendingSessionId();
  refresh();
}
