import { cartLineInputSchema, CART_COOKIE_MAX_AGE_SECONDS } from "./cookie";

/**
 * Remembers which bandana was free, so the cart can say when it stops being free. It holds only a
 * variant id and only decides whether the notice is shown: prices never read it, so editing it
 * can't change what anyone pays (the rules in free-bandana.ts run again on every request).
 */
export const FREE_BANDANA_COOKIE = "free-bandana";
/** Same life as the cart it belongs to. */
export const FREE_BANDANA_COOKIE_MAX_AGE_SECONDS = CART_COOKIE_MAX_AGE_SECONDS;

/** The variant id in the cookie, or undefined when it is missing or malformed. */
export function parseFreeBandanaCookie(raw: string | undefined): number | undefined {
  const parsed = cartLineInputSchema.shape.variantId.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}
