export type AddToCartInput = { variantId: number; quantity: number };

/**
 * TODO (Phase 4): placeholder. Replace with the real cart action (cookie cart
 * holding variant ids and quantities). Prices and stock are re-read from the
 * database at checkout, so only these two fields are ever sent.
 */
export function addToCart(input: AddToCartInput): void {
  void input;
}
