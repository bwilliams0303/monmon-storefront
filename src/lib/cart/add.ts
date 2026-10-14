import { STORE_CONFIG } from "@/lib/store-config";

export type AddPlan =
  | { ok: true; quantity: number; message: string }
  | { ok: false; message: string };

/**
 * Decides the new quantity of a cart line when the shopper adds more of it.
 * Caps at what is available now and at the per-line limit, with a friendly message.
 */
export function planAdd(input: {
  inCart: number;
  requested: number;
  available: number;
}): AddPlan {
  const { inCart, requested, available } = input;
  if (available <= 0) {
    return { ok: false, message: "Sorry, this item is sold out." };
  }
  const cap = Math.min(available, STORE_CONFIG.maxQuantityPerLine);
  if (inCart >= cap) {
    return {
      ok: false,
      message:
        available < STORE_CONFIG.maxQuantityPerLine
          ? `You already have all ${cap} available in your cart.`
          : `You can have at most ${cap} of this item in your cart.`,
    };
  }
  const wanted = inCart + requested;
  if (wanted <= cap) {
    return { ok: true, quantity: wanted, message: "Added to cart." };
  }
  return {
    ok: true,
    quantity: cap,
    message:
      available < STORE_CONFIG.maxQuantityPerLine
        ? `Only ${cap} available, so we set the quantity in your cart to ${cap}.`
        : `The limit is ${cap} per item, so we set the quantity in your cart to ${cap}.`,
  };
}
