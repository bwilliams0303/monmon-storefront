import { getDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { logSecurityEvent, reportError } from "@/lib/monitoring";
import { STRIPE_WEBHOOK_REJECTED, stripeWebhookRejection } from "@/lib/monitoring/security-log";
import { handleStripeEvent, verifyStripeEvent } from "@/lib/orders/events";
import { getStripe } from "@/lib/stripe";

// POST handlers are never cached and this runs on the Node.js runtime (the default).

/**
 * Stripe webhook endpoint. The signature is checked against the raw body (read
 * with `request.text()`, never parsed first). Bad, missing or stale (over 5
 * minutes old) signature, or a live/test event sent to the wrong stage: 400.
 * A failure while handling an event: 500, so Stripe retries; handlers are
 * idempotent. Event types we do not handle get a 200 straight away.
 */
export async function POST(request: Request) {
  let stripe: ReturnType<typeof getStripe>;
  let config: ReturnType<typeof env>;
  try {
    stripe = getStripe();
    config = env();
  } catch (error) {
    // A broken deploy (missing or invalid secrets), not a bad request: report it and 500 so Stripe retries.
    reportError(error, {
      label: "Stripe webhook could not load its configuration",
      path: "/api/webhooks/stripe",
      method: "POST",
      routeType: "route",
    });
    return new Response("Webhook misconfigured", { status: 500 });
  }
  const rawBody = await request.text();
  const { APP_STAGE: stage, PAYMENTS_TEST_MODE, STRIPE_WEBHOOK_SECRET } = config;

  let event;
  try {
    event = verifyStripeEvent(
      rawBody,
      request.headers.get("stripe-signature"),
      STRIPE_WEBHOOK_SECRET,
      stripe,
      stage,
      PAYMENTS_TEST_MODE,
    );
  } catch (error) {
    // A security event, not an error report: one random probe must not email anyone (20 in 5 minutes
    // trips the security alarm). A real misconfiguration is caught by the cron's paid-without-order check.
    // Only a fixed category is logged, never the error's text.
    logSecurityEvent({
      event: STRIPE_WEBHOOK_REJECTED,
      path: "/api/webhooks/stripe",
      reason: stripeWebhookRejection(error),
    });
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    await handleStripeEvent(event, { db: getDb(), stripe, sendEmail, stage });
  } catch (error) {
    reportError(error, {
      label: `Stripe webhook ${event.type} (${event.id}) failed`,
      path: "/api/webhooks/stripe",
      method: "POST",
      routeType: "route",
    });
    return new Response("Webhook handler failed", { status: 500 });
  }
  return Response.json({ received: true });
}
