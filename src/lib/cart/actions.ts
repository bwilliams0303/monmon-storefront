"use server";

import { refresh } from "next/cache";
import { planAdd } from "./add";
import { cartLineInputSchema, setLineQuantity } from "./cookie";
import { getBandanaOptions, getCartFreeBandana, getVariantRoles } from "./free-bandana-data";
import { getBuyableVariant } from "./queries";
import {
  clearFreeBandanaVariant,
  readCart,
  readFreeBandanaVariant,
  writeCart,
  writeFreeBandanaVariant,
} from "./store";
import type { CartLine } from "./cookie";

/**
 * Remembers which bandana is free after the cart changed, so the cart can tell the shopper when it
 * stops being free (see FREE_BANDANA_COOKIE). A bandana that is free is remembered; one that was
 * free and is still in a cart that no longer qualifies stays remembered (the notice); anything else
 * is forgotten. The cookie only decides whether the notice shows: the rules decide every price.
 */
async function rememberFreeBandana(cart: readonly CartLine[]): Promise<void> {
  const state = await getCartFreeBandana(cart);
  if (state.freeVariantId !== null) {
    await writeFreeBandanaVariant(state.freeVariantId);
    return;
  }
  const remembered = await readFreeBandanaVariant();
  if (remembered === undefined) return;
  const stillThere = cart.some((line) => line.variantId === remembered);
  if (!stillThere || state.qualifies) await clearFreeBandanaVariant();
}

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
  return addToCart(parsed.data.variantId, parsed.data.quantity);
}

async function addToCart(variantId: number, quantity: number): Promise<AddToCartResult> {
  const variant = await getBuyableVariant(variantId);
  if (!variant) {
    return { ok: false, message: "Sorry, this item is no longer available." };
  }

  const cart = await readCart();
  const inCart = cart.find((l) => l.variantId === variantId)?.quantity ?? 0;
  const plan = planAdd({ inCart, requested: quantity, available: variant.available });
  if (!plan.ok) return plan;

  const next = setLineQuantity(cart, variantId, plan.quantity);
  await writeCart(next);
  await rememberFreeBandana(next);
  return { ok: true, message: plan.message };
}

/**
 * The cart's "choose your print" buttons: adds one bandana by the normal add path (same checks,
 * same stock limits) and stays on the cart. Whether it is free is decided by the rules, not here.
 * Only a current bandana option is accepted, and only while the cart has no bandana yet, so a
 * double click, a second tab or a crafted post can never make the quantity more than 1.
 */
export async function addBandanaAction(formData: FormData): Promise<void> {
  const parsed = formSchema.safeParse({ variantId: formData.get("variantId") });
  if (!parsed.success) return;
  const options = await getBandanaOptions();
  if (!options.some((option) => option.variantId === parsed.data.variantId)) return;
  const cart = await readCart();
  const roles = await getVariantRoles(cart.map((line) => line.variantId));
  if ([...roles.values()].includes("bandana")) return;
  await addToCart(parsed.data.variantId, 1);
  refresh();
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
    const next = setLineQuantity(cart, parsed.data.variantId, parsed.data.quantity);
    await writeCart(next);
    await rememberFreeBandana(next);
  }
  refresh();
}

export async function removeFromCartAction(formData: FormData): Promise<void> {
  const parsed = formSchema.safeParse({ variantId: formData.get("variantId") });
  if (!parsed.success) return;
  const next = setLineQuantity(await readCart(), parsed.data.variantId, 0);
  await writeCart(next);
  await rememberFreeBandana(next);
  refresh();
}
