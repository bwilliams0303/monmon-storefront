import "server-only";
import { env } from "@/lib/env";

/** True when the configured Stripe key is a test-mode key (`sk_test_`, or a restricted `rk_test_`). */
export function isStripeTestMode(secretKey: string = env().STRIPE_SECRET_KEY): boolean {
  return secretKey.startsWith("sk_test_") || secretKey.startsWith("rk_test_");
}

/**
 * Link into the Stripe dashboard that matches the configured key: test-mode keys get the
 * `/test` dashboard, anything else the live one. `path` is relative to the dashboard root,
 * e.g. `payments/pi_123`; encode ids yourself.
 */
export function stripeDashboardUrl(
  path: string,
  secretKey: string = env().STRIPE_SECRET_KEY,
): string {
  const mode = isStripeTestMode(secretKey) ? "/test" : "";
  return `https://dashboard.stripe.com${mode}/${path.replace(/^\/+/, "")}`;
}
