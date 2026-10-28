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

/**
 * Trying a discount code in the cart (the Apply button). Codes are guessable by a script, so every
 * attempt counts, valid or not: 10 per 10 minutes per IP. A shopper retyping a typo a few times is
 * fine; a guessing script is stopped after ten tries. A blocked attempt is not recorded, so
 * hammering the button does not extend the wait. The limiter logs a "rate_limited" security event.
 */
export const DISCOUNT_APPLY_IP_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 10 * 60 };

/** The same cap per signed-in customer, so changing IP does not reset the guessing. */
export const DISCOUNT_APPLY_CUSTOMER_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 10 * 60 };

/**
 * The public contact form (src/lib/support) emails the owner's inbox and, usually, the sender, so
 * three layers cap it. Each can be changed without a code change through an environment variable
 * written "count/minutes" (CONTACT_LIMIT_PER_IP="5/60" means 5 per 60 minutes). A value that does
 * not parse, or that asks for a window over 24 hours (the limiter keeps rows for 24 hours), is
 * ignored with one log line and the default below is used. See docs/CONTACT_FORM.md.
 *
 * Per IP: 5 per hour. A family on one connection might send two or three, a script sends hundreds.
 */
export const CONTACT_IP_LIMIT: RateLimitRule = { limit: 5, windowSeconds: 60 * 60 };

/**
 * Per customer email (lowercased): 3 per 12 hours. Stops one address being mail-bombed with
 * confirmations, and one customer from flooding the inbox from many IPs.
 */
export const CONTACT_EMAIL_LIMIT: RateLimitRule = { limit: 3, windowSeconds: 12 * 60 * 60 };

/**
 * Site-wide ceiling: 60 per hour. The last line of defence against a distributed flood: it keeps the
 * inbox usable and SES's bounce/complaint reputation safe. Far above real traffic for a small shop.
 */
export const CONTACT_GLOBAL_LIMIT: RateLimitRule = { limit: 60, windowSeconds: 60 * 60 };

/** The longest window the limiter can honour: it deletes rows older than this (RETENTION_SECONDS in index.ts). */
const MAX_WINDOW_MINUTES = 24 * 60;

const warned = new Set<string>();

/**
 * Reads a "count/minutes" override. Blank or unset returns the default silently; anything invalid
 * returns the default and logs once per variable (never the value's contents beyond the name).
 */
export function parseLimitOverride(
  name: string,
  raw: string | undefined,
  fallback: RateLimitRule,
): RateLimitRule {
  if (raw === undefined || raw.trim() === "") return fallback;
  const match = /^\s*(\d{1,6})\s*\/\s*(\d{1,5})\s*$/.exec(raw);
  const limit = match ? Number(match[1]) : 0;
  const minutes = match ? Number(match[2]) : 0;
  if (limit >= 1 && minutes >= 1 && minutes <= MAX_WINDOW_MINUTES) {
    return { limit, windowSeconds: minutes * 60 };
  }
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(
      `[rate-limit] ${name} is not "count/minutes" with a window of 1 to ${MAX_WINDOW_MINUTES} minutes; using the default.`,
    );
  }
  return fallback;
}

/** Test helper: forget which variables have already been warned about. */
export function resetLimitWarnings(): void {
  warned.clear();
}
