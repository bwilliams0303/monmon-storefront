import "server-only";
import Stripe from "stripe";
import { env } from "@/lib/env";

let cached: Stripe | undefined;

/**
 * Server-side Stripe client, created on first use so builds work without keys.
 * `env()` only accepts `sk_test_` keys, so this can only ever talk to test mode.
 */
export function getStripe(): Stripe {
  cached ??= new Stripe(env().STRIPE_SECRET_KEY, { maxNetworkRetries: 2 });
  return cached;
}
