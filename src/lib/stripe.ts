import "server-only";
import Stripe from "stripe";
import { env } from "@/lib/env";

/**
 * A per-attempt timeout (the SDK default is 80 seconds) so the retries fit inside the web Lambda's
 * 45 seconds: 3 attempts x 8 s = 24 s. Matches the cron client in src/jobs/expire-holds.ts.
 */
export const STRIPE_CLIENT_OPTIONS = { maxNetworkRetries: 2, timeout: 8_000 } as const;

let cached: Stripe | undefined;

/**
 * Server-side Stripe client, created on first use so builds work without keys.
 * `env()` only accepts live keys (`sk_live_` or restricted `rk_live_`) when APP_STAGE is production, so every other stage
 * can only ever talk to test mode.
 */
export function getStripe(): Stripe {
  cached ??= new Stripe(env().STRIPE_SECRET_KEY, { ...STRIPE_CLIENT_OPTIONS });
  return cached;
}
