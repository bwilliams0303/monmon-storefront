import { z } from "zod";
import { int4IdFromString } from "../ids.ts";

export const MAX_PRINT_ORDERS = 100;

const orderId = int4IdFromString("Order ids must be positive integers.");

const idsSchema = z
  .array(orderId)
  .min(1)
  .max(MAX_PRINT_ORDERS, `Print at most ${MAX_PRINT_ORDERS} orders at a time.`)
  // De-duplicate, keeping the first occurrence so the requested order is preserved.
  .transform((ids) => [...new Set(ids)]);

export type ParsedIds = { ok: true; ids: number[] } | { ok: false; error: string };

const USAGE = "Pass ids as a comma-separated list of order ids, for example ?ids=1,2,3.";

/**
 * Parses the `ids` query parameter: a comma-separated list of 1 to 100 positive integers.
 * Duplicates are dropped and the first-seen order is kept.
 */
export function parseOrderIds(raw: string | null | undefined): ParsedIds {
  if (!raw || !raw.trim()) return { ok: false, error: USAGE };
  const parsed = idsSchema.safeParse(raw.split(",").map((part) => part.trim()));
  if (parsed.success) return { ok: true, ids: parsed.data };
  return { ok: false, error: parsed.error.issues[0]?.message ?? USAGE };
}
