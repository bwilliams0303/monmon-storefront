import { NextResponse, type NextRequest } from "next/server";
import { mayLookUpCheckoutSession } from "@/lib/checkout/known-session";
import { abandonCheckoutSession } from "@/lib/checkout/start";
import {
  PENDING_CHECKOUT_COOKIE,
  parseSessionId,
} from "@/lib/checkout/pending";
import { getDb } from "@/lib/db";
import { siteUrl } from "@/lib/site";
import { getStripe } from "@/lib/stripe";

/**
 * Where Stripe sends shoppers who click "back". If the session is this
 * browser's pending session and still open, expire it and release its stock
 * holds right away, then send the shopper back to the cart. A session id from
 * anywhere else does nothing (it must match the pending cookie and be an id our
 * database issued).
 */
export async function GET(request: NextRequest) {
  const sessionId = parseSessionId(request.nextUrl.searchParams.get("session_id"));
  const pending = parseSessionId(request.cookies.get(PENDING_CHECKOUT_COOKIE)?.value);

  const response = NextResponse.redirect(new URL("/cart?notice=canceled", siteUrl()));
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "no-store");

  // The cookie is client-controlled, so an id we never issued (or a flood of lookups) never reaches Stripe.
  if (sessionId && sessionId === pending && (await mayLookUpCheckoutSession(sessionId))) {
    const outcome = await abandonCheckoutSession(sessionId, {
      db: getDb(),
      stripe: getStripe(),
    });
    if (outcome === "released") response.cookies.delete(PENDING_CHECKOUT_COOKIE);
  }
  return response;
}
