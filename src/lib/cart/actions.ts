"use server";

import { refresh } from "next/cache";
import { planAdd } from "./add";
import { cartLineInputSchema, setLineQuantity } from "./cookie";
import { getBuyableVariant } from "./queries";
import { readCart, writeCart } from "./store";

export type AddToCartResult = { ok: boolean; message: string };

/**
 * Adds a variant to the cookie cart. Only a variant id and quantity are
 * accepted; both are validated, and the variant is checked against the
 * database (active variant, active product, units available).
 */
export async function addToCartAction(input: unknown): Promise<AddToCartResult> {
  const parsed = cartLineInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Choose a size and quantity first." };
  }
  const { variantId, quantity } = parsed.data;

  const variant = await getBuyableVariant(variantId);
  if (!variant) {
    return { ok: false, message: "Sorry, this item is no longer available." };
  }

  const cart = await readCart();
  const inCart = cart.find((l) => l.variantId === variantId)?.quantity ?? 0;
  const plan = planAdd({ inCart, requested: quantity, available: variant.available });
  if (!plan.ok) return plan;

  await writeCart(setLineQuantity(cart, variantId, plan.quantity));
  return { ok: true, message: plan.message };
}

const formSchema = cartLineInputSchema.pick({ variantId: true });

/**
 * Cart page form action: sets a line's quantity. The new quantity is validated
 * (1 to the per-line max); availability is shown on the cart page and enforced
 * again at checkout.
 */
export async function setQuantityAction(formData: FormData): Promise<void> {
  const parsed = cartLineInputSchema.safeParse({
    variantId: formData.get("variantId"),
    quantity: formData.get("quantity"),
  });
  if (!parsed.success) return;
  const cart = await readCart();
  if (cart.some((l) => l.variantId === parsed.data.variantId)) {
    await writeCart(setLineQuantity(cart, parsed.data.variantId, parsed.data.quantity));
  }
  refresh();
}

export async function removeFromCartAction(formData: FormData): Promise<void> {
  const parsed = formSchema.safeParse({ variantId: formData.get("variantId") });
  if (!parsed.success) return;
  const cart = await readCart();
  await writeCart(setLineQuantity(cart, parsed.data.variantId, 0));
  refresh();
}
