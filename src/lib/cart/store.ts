import "server-only";
import { cookies } from "next/headers";
import {
  CART_COOKIE,
  CART_COOKIE_MAX_AGE_SECONDS,
  parseCart,
  serializeCart,
  type CartLine,
} from "./cookie";
import {
  FREE_BANDANA_COOKIE,
  FREE_BANDANA_COOKIE_MAX_AGE_SECONDS,
  parseFreeBandanaCookie,
} from "./free-bandana-cookie";
import {
  DISCOUNT_COOKIE,
  DISCOUNT_COOKIE_MAX_AGE_SECONDS,
  parseDiscountCookie,
} from "./discount-cookie";

/** Reads the cart cookie. Works in Server Components and Server Actions. */
export async function readCart(): Promise<CartLine[]> {
  const store = await cookies();
  return parseCart(store.get(CART_COOKIE)?.value);
}

/** Writes the cart cookie. Server Actions and Route Handlers only. */
export async function writeCart(lines: readonly CartLine[]): Promise<void> {
  const store = await cookies();
  if (lines.length === 0) {
    store.delete(CART_COOKIE);
    store.delete(FREE_BANDANA_COOKIE); // nothing left to be free
    return;
  }
  store.set(CART_COOKIE, serializeCart(lines), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE_SECONDS,
  });
}

/** The discount code applied in the cart (not yet checked: validate it before trusting it). */
export async function readDiscountCode(): Promise<string | undefined> {
  const store = await cookies();
  return parseDiscountCookie(store.get(DISCOUNT_COOKIE)?.value);
}

/** Server Actions and Route Handlers only. */
export async function writeDiscountCode(code: string): Promise<void> {
  const store = await cookies();
  store.set(DISCOUNT_COOKIE, code, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DISCOUNT_COOKIE_MAX_AGE_SECONDS,
  });
}

/** Server Actions and Route Handlers only. */
export async function clearDiscountCode(): Promise<void> {
  const store = await cookies();
  store.delete(DISCOUNT_COOKIE);
}

/** The bandana that was free in this cart (only decides whether the "no longer free" notice shows). */
export async function readFreeBandanaVariant(): Promise<number | undefined> {
  const store = await cookies();
  return parseFreeBandanaCookie(store.get(FREE_BANDANA_COOKIE)?.value);
}

/** Server Actions and Route Handlers only. */
export async function writeFreeBandanaVariant(variantId: number): Promise<void> {
  const store = await cookies();
  store.set(FREE_BANDANA_COOKIE, String(variantId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: FREE_BANDANA_COOKIE_MAX_AGE_SECONDS,
  });
}

/** Server Actions and Route Handlers only. */
export async function clearFreeBandanaVariant(): Promise<void> {
  const store = await cookies();
  store.delete(FREE_BANDANA_COOKIE);
}
