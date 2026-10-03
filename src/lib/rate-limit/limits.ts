import type { RateLimitRule } from "./index";

/** Starting a checkout holds stock for 15 minutes, so cap how often one IP can do it. */
export const CHECKOUT_START_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 15 * 60 };

/** Each reset request can trigger a Cognito lookup and an email. Per IP, on top of the per-email caps. */
export const PASSWORD_RESET_IP_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };

/** Per customer. Edits count too, since they go back to moderation. */
export const REVIEW_SUBMIT_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };
