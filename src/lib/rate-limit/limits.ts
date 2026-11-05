import type { RateLimitRule } from "./index";

/** Starting a checkout holds stock for 15 minutes, so cap how often one IP can do it. */
export const CHECKOUT_START_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 15 * 60 };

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

/** Prelaunch email list sign-up (/api/join), per IP. Each real attempt is one call to Klaviyo. */
export const JOIN_LIMIT: RateLimitRule = { limit: 5, windowSeconds: 10 * 60 };

/** Per customer. A cancel makes a Stripe refund, so a stuck script must not hammer it. */
export const CANCEL_ORDER_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };
