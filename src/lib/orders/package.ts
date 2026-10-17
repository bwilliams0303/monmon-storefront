import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { orders, packagePresets, type Db } from "@/lib/db";

/** Per-order outcome of a bulk operation. `error` is a message safe to show an admin. */
export type OrderResult =
  | { orderId: number; ok: true }
  | { orderId: number; ok: false; error: string };

const setOrderPackageSchema = z.object({
  orderIds: z.array(z.number().int().positive()).min(1).max(500),
  presetId: z.number().int().positive().nullable(),
});

/**
 * Saves the package chosen for each order (`null` = "use the recommended package").
 * Only orders that are still `unfulfilled` or `on_hold` can change; shipped and
 * canceled orders are reported as failures. Returns one result per distinct id,
 * in the order given. If the preset does not exist, every order fails and nothing
 * is written. Throws on malformed input (not an array of positive ids, etc.).
 */
export async function setOrderPackage(
  db: Db,
  orderIds: number[],
  presetId: number | null,
): Promise<OrderResult[]> {
  const parsed = setOrderPackageSchema.safeParse({ orderIds, presetId });
  if (!parsed.success) throw new Error("setOrderPackage: invalid order ids or package id.");
  const ids = [...new Set(parsed.data.orderIds)];

  if (parsed.data.presetId !== null) {
    const [preset] = await db
      .select({ id: packagePresets.id })
      .from(packagePresets)
      .where(eq(packagePresets.id, parsed.data.presetId));
    if (!preset) {
      return ids.map((orderId) => ({
        orderId,
        ok: false,
        error: "That package no longer exists.",
      }));
    }
  }

  const updated = await db
    .update(orders)
    .set({ packagePresetId: parsed.data.presetId })
    .where(
      and(inArray(orders.id, ids), inArray(orders.fulfillmentStatus, ["unfulfilled", "on_hold"])),
    )
    .returning({ id: orders.id });
  const updatedIds = new Set(updated.map((row) => row.id));

  const missing = ids.filter((id) => !updatedIds.has(id));
  const found = missing.length
    ? await db
        .select({ id: orders.id, fulfillmentStatus: orders.fulfillmentStatus })
        .from(orders)
        .where(inArray(orders.id, missing))
    : [];
  const statusById = new Map(found.map((row) => [row.id, row.fulfillmentStatus]));

  return ids.map((orderId): OrderResult => {
    if (updatedIds.has(orderId)) return { orderId, ok: true };
    const status = statusById.get(orderId);
    if (!status) return { orderId, ok: false, error: "That order could not be found." };
    return {
      orderId,
      ok: false,
      error: `The package cannot be changed on a ${status === "shipped" ? "shipped" : "canceled"} order.`,
    };
  });
}

/** The scale weight is the whole packed parcel; 2400 oz (150 lb) is the carrier maximum. */
export const MAX_ACTUAL_WEIGHT_OZ = 2400;

const setActualWeightSchema = z.object({
  orderId: z.number().int().positive(),
  weightOz: z.number().min(0.1).max(MAX_ACTUAL_WEIGHT_OZ).nullable(),
});

/**
 * Saves (or, with `null`, clears) the scale weight of one order's packed parcel, in ounces. Only
 * orders that are still `unfulfilled` or `on_hold` can change. Throws on a weight that is not a
 * number from 0.1 to 2400.
 */
export async function setOrderActualWeight(
  db: Db,
  orderId: number,
  weightOz: number | null,
): Promise<OrderResult> {
  const parsed = setActualWeightSchema.safeParse({ orderId, weightOz });
  if (!parsed.success) throw new Error("setOrderActualWeight: invalid order id or weight.");

  const updated = await db
    .update(orders)
    .set({ actualWeightOz: parsed.data.weightOz })
    .where(
      and(eq(orders.id, orderId), inArray(orders.fulfillmentStatus, ["unfulfilled", "on_hold"])),
    )
    .returning({ id: orders.id });
  if (updated.length > 0) return { orderId, ok: true };

  const [found] = await db
    .select({ fulfillmentStatus: orders.fulfillmentStatus })
    .from(orders)
    .where(eq(orders.id, orderId));
  if (!found) return { orderId, ok: false, error: "That order could not be found." };
  return {
    orderId,
    ok: false,
    error: `The weight cannot be changed on a ${found.fulfillmentStatus === "shipped" ? "shipped" : "canceled"} order.`,
  };
}
