import type { RateLimitRule } from "./index";

/**
 * Starting a checkout holds stock for 15 minutes and creates a Stripe session, so cap how often one
 * IP can do it. 5 per 15 minutes: a real shopper starts once, maybe twice (back button, fixing the
 * cart), and a start that finds a stock problem counts too. Each start also releases the shopper's
 * previous hold, so honest retries never pile up. The unit cap below is the stronger defence.
 */
export const CHECKOUT_START_LIMIT: RateLimitRule = { limit: 5, windowSeconds: 15 * 60 };

/**
 * Most units one client (hashed IP) may have on active, unexpired stock holds at once, counting the
 * checkout being started. Without it, an anonymous attacker who drops cookies and starts a checkout
 * every 15 minutes could hold 30 lines x 10 units and keep every variant at 0 forever. 20 units is
 * well above a normal order for a small clothing shop. Signed-in admins are exempt.
 */
export const MAX_HELD_UNITS_PER_CLIENT = 20;

/** Each reset request can trigger a Cognito lookup and an email. Per IP, on top of the per-email caps. */
export const PASSWORD_RESET_IP_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };

/** Per customer. Edits count too, since they go back to moderation. */
export const REVIEW_SUBMIT_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };

/**
 * Submitting the reset form can call Cognito's AdminSetUserPassword. Each code already allows only
 * 5 guesses; this per-IP cap stops one client spraying guesses across many addresses.
 */
export const PASSWORD_RESET_SUBMIT_IP_LIMIT: RateLimitRule = { limit: 20, windowSeconds: 60 * 60 };

/**
 * Per IP, shared by /auth/login/start and /auth/callback (one sign-in uses about two). The password
 * form itself is on Cognito's managed login, which locks out repeated wrong passwords on its own.
 */
export const SIGN_IN_IP_LIMIT: RateLimitRule = { limit: 30, windowSeconds: 15 * 60 };

/** Per customer. A cancel makes a Stripe refund, so a stuck script must not hammer it. */
export const CANCEL_ORDER_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };

/**
 * Per IP, shared by the checkout success page, finishing a checkout and the back-from-Stripe route.
 * Each one calls Stripe (uncached) for a session id we issued. A real buyer needs a handful of
 * lookups (page load, the cart clearing, a refresh or two), so 30 per 10 minutes is generous.
 */
export const CHECKOUT_LOOKUP_LIMIT: RateLimitRule = { limit: 30, windowSeconds: 10 * 60 };
