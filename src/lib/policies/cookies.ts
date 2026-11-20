import {
  AUTH_TX_COOKIE,
  AUTH_TX_MAX_AGE_SECONDS,
  ID_TOKEN_COOKIE,
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  REFRESH_TOKEN_COOKIE,
} from "@/lib/auth/constants";
import { CART_COOKIE, CART_COOKIE_MAX_AGE_SECONDS } from "@/lib/cart/cookie";
import { DISCOUNT_COOKIE, DISCOUNT_COOKIE_MAX_AGE_SECONDS } from "@/lib/cart/discount-cookie";
import { FREE_BANDANA_COOKIE, FREE_BANDANA_COOKIE_MAX_AGE_SECONDS } from "@/lib/cart/free-bandana-cookie";
import { PENDING_CHECKOUT_COOKIE, PENDING_MAX_AGE_SECONDS } from "@/lib/checkout/pending";

/** 600 -> "10 minutes", 7200 -> "2 hours", 2592000 -> "30 days". */
function describeSeconds(seconds: number): string {
  const units = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ] as const;
  for (const [unit, size] of units) {
    if (seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${unit}${n === 1 ? "" : "s"}`;
    }
  }
  return `${seconds} seconds`;
}

export type SiteCookie = {
  /** The cookie's real name, imported from the module that sets it. */
  name: string;
  purpose: string;
  /** How long the browser keeps it. */
  lasts: string;
};

/**
 * Every cookie this site sets itself, for the cookie policy (/policies/cookies). All are strictly
 * necessary (cart, checkout and sign-in), set with httpOnly and sameSite=lax, and Secure in
 * production. The names and lifetimes come from the code that sets them, so the page cannot drift.
 * The test in cookies.test.ts fails if a new `export const X_COOKIE` is added anywhere in src/ and
 * not listed here. When you add a cookie, list it here and keep the cookie policy's wording true.
 */
export const SITE_COOKIES: readonly SiteCookie[] = [
  {
    name: CART_COOKIE,
    purpose: "Remembers what is in your cart (only product option numbers and quantities, never prices).",
    lasts: describeSeconds(CART_COOKIE_MAX_AGE_SECONDS),
  },
  {
    name: DISCOUNT_COOKIE,
    purpose: "Remembers a discount code you applied in your cart (only the code, never a price). Set only if you apply one.",
    lasts: describeSeconds(DISCOUNT_COOKIE_MAX_AGE_SECONDS),
  },
  {
    name: FREE_BANDANA_COOKIE,
    purpose:
      "Remembers which free dog bandana was in your cart, so we can tell you if it stops being free (only a product option number, never a price). Set only if your cart qualifies.",
    lasts: describeSeconds(FREE_BANDANA_COOKIE_MAX_AGE_SECONDS),
  },
  {
    name: PENDING_CHECKOUT_COOKIE,
    purpose:
      "Remembers the checkout you started, so the items we are holding for you can be released if you go back instead of paying.",
    lasts: describeSeconds(PENDING_MAX_AGE_SECONDS),
  },
  {
    name: ID_TOKEN_COOKIE,
    purpose: "Keeps you signed in. Set only if you sign in to an account.",
    // Same as the sign-in service's ID token life (idTokenValidity in infra/auth.ts). It is renewed
    // from the refresh cookie below, so you are not asked to sign in again each hour.
    lasts: "1 hour (renewed while you stay signed in)",
  },
  {
    name: REFRESH_TOKEN_COOKIE,
    purpose: "Lets us renew your sign-in so you stay signed in on this device. Set only if you sign in.",
    lasts: describeSeconds(REFRESH_COOKIE_MAX_AGE_SECONDS),
  },
  {
    name: AUTH_TX_COOKIE,
    purpose: "Protects the sign-in step itself. It exists only while you are being sent to and from the sign-in page.",
    lasts: describeSeconds(AUTH_TX_MAX_AGE_SECONDS),
  },
];
