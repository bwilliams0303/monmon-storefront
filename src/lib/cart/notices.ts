const NOTICES: Record<string, string> = {
  stock:
    "Some items in your cart changed while we were checking stock. Nothing was charged. Review the notes below.",
  canceled: "Checkout was canceled. Your cart is still here.",
};

/**
 * The banner for `/cart?notice=<key>`. The key comes straight from the URL, so only the keys listed
 * above count: `?notice=__proto__` or `?notice=constructor` would otherwise find an inherited
 * property and crash the page when it was rendered.
 */
export function cartNotice(key: unknown): string | undefined {
  return typeof key === "string" && Object.hasOwn(NOTICES, key) ? NOTICES[key] : undefined;
}
