import { STORE_CONFIG } from "../store-config.ts";

/**
 * What the cart page shows between a click on Update or Remove and the server's answer. Only the
 * edited line's quantity and own total (unit price x quantity) are worked out here; every figure
 * that depends on a server rule (discounts, free shipping, free bandana, stock) is never guessed.
 */
export type CartIntent =
  | { kind: "set"; variantId: number; quantity: number }
  | { kind: "remove"; variantId: number };

/** The updates in flight, one per form. */
export type IntentMap = Readonly<Record<string, CartIntent>>;

export function intentKey(intent: Pick<CartIntent, "kind" | "variantId">): string {
  return `${intent.kind}:${intent.variantId}`;
}

export function addIntent(map: IntentMap, intent: CartIntent): IntentMap {
  return { ...map, [intentKey(intent)]: intent };
}

export function dropIntent(map: IntentMap, key: string): IntentMap {
  if (!(key in map)) return map;
  return Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));
}

export function hasPendingIntents(map: IntentMap): boolean {
  return Object.keys(map).length > 0;
}

/**
 * Reads a submitted cart form the way the server action does. A quantity outside 1 to the
 * per-line maximum is clamped, never trusted (the server refuses it outright, so the page then
 * shows the saved quantity). Null when the form has no usable variant id.
 */
export function intentFromForm(kind: CartIntent["kind"], data: FormData | null): CartIntent | null {
  if (!data) return null;
  const variantId = Number(data.get("variantId"));
  if (!Number.isInteger(variantId) || variantId <= 0) return null;
  if (kind === "remove") return { kind, variantId };
  const asked = Number(data.get("quantity"));
  if (!Number.isFinite(asked)) return null;
  const quantity = Math.min(STORE_CONFIG.maxQuantityPerLine, Math.max(1, Math.round(asked)));
  return { kind, variantId, quantity };
}

export type LineView = {
  removed: boolean;
  quantity: number;
  /** The line's own total, or null when the page must keep showing the server's figure. */
  lineTotalCents: number | null;
};

/**
 * One line as it should look right now. `guessTotal` is false for a line whose total follows a
 * server rule (the free bandana line), which keeps the server's figure until the answer arrives.
 */
export function optimisticLine(
  line: { variantId: number; quantity: number; unitPriceCents: number; guessTotal: boolean },
  intents: IntentMap,
): LineView {
  if (`remove:${line.variantId}` in intents) {
    return { removed: true, quantity: line.quantity, lineTotalCents: null };
  }
  const set = intents[`set:${line.variantId}`];
  if (set?.kind === "set" && set.quantity !== line.quantity) {
    return {
      removed: false,
      quantity: set.quantity,
      lineTotalCents: line.guessTotal ? line.unitPriceCents * set.quantity : null,
    };
  }
  return { removed: false, quantity: line.quantity, lineTotalCents: null };
}
