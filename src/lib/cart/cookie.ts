import { z } from "zod";
import { int4Number } from "../ids.ts";
import { STORE_CONFIG } from "@/lib/store-config";

/**
 * The cart cookie holds only variant ids and quantities. Prices, names and
 * stock are always re-read from the database, so nothing a client sends can
 * change what it pays.
 */
export const CART_COOKIE = "cart";
export const CART_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export type CartLine = { variantId: number; quantity: number };

const variantIdSchema = int4Number;

const lineSchema = z.object({
  variantId: variantIdSchema,
  quantity: z.number().int().positive(),
});

/** Variant id and quantity from any untrusted source (form field, action argument). */
export const cartLineInputSchema = z.object({
  variantId: z.coerce.number().pipe(variantIdSchema),
  quantity: z.coerce.number().int().min(1).max(STORE_CONFIG.maxQuantityPerLine),
});

/** Merges duplicate variants, clamps quantities to the configured max, caps the line count. */
export function normalizeCart(lines: readonly CartLine[]): CartLine[] {
  const merged = new Map<number, number>();
  for (const line of lines) {
    merged.set(line.variantId, (merged.get(line.variantId) ?? 0) + line.quantity);
  }
  return [...merged]
    .slice(0, STORE_CONFIG.maxCartLines)
    .map(([variantId, quantity]) => ({
      variantId,
      quantity: Math.min(quantity, STORE_CONFIG.maxQuantityPerLine),
    }));
}

/** Parses the cookie value. Anything malformed is dropped; a bad cookie is an empty cart. */
export function parseCart(raw: string | undefined): CartLine[] {
  if (!raw) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(json)) return [];
  const valid: CartLine[] = [];
  for (const item of json) {
    const result = lineSchema.safeParse(item);
    if (result.success) {
      valid.push({
        variantId: result.data.variantId,
        quantity: result.data.quantity,
      });
    }
  }
  return normalizeCart(valid);
}

export function serializeCart(lines: readonly CartLine[]): string {
  return JSON.stringify(
    normalizeCart(lines).map(({ variantId, quantity }) => ({ variantId, quantity })),
  );
}

/** Total units in the cart (for the header badge). */
export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/** Sets a line's quantity (0 removes it) keeping line order. Returns a new array. */
export function setLineQuantity(
  lines: readonly CartLine[],
  variantId: number,
  quantity: number,
): CartLine[] {
  const exists = lines.some((line) => line.variantId === variantId);
  if (quantity <= 0) return lines.filter((line) => line.variantId !== variantId);
  if (!exists) return normalizeCart([...lines, { variantId, quantity }]);
  return normalizeCart(
    lines.map((line) => (line.variantId === variantId ? { variantId, quantity } : line)),
  );
}
