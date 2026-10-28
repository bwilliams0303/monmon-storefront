import { normalizeDiscountCode } from "@/lib/discounts/code";
import { CART_COOKIE_MAX_AGE_SECONDS } from "./cookie";

/**
 * The discount code applied in the cart. Like the cart cookie it holds no prices: only the code
 * text the shopper applied. The code is looked up and checked again on every cart view and when
 * checkout starts, so editing this cookie can't get a discount that validation would refuse.
 */
export const DISCOUNT_COOKIE = "discount";
/** Same life as the cart it belongs to. */
export const DISCOUNT_COOKIE_MAX_AGE_SECONDS = CART_COOKIE_MAX_AGE_SECONDS;

/** The code in the cookie, or undefined when it is missing or malformed. */
export function parseDiscountCookie(raw: string | undefined): string | undefined {
  return normalizeDiscountCode(raw) ?? undefined;
}
