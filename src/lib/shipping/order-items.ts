import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { orderItems, variants, type Db } from "@/lib/db";
import type { MeasuredItem } from "./recommend";

export type OrderLine = MeasuredItem & { orderItemId: number };

/**
 * ADMIN AND SHIPPING USE ONLY: the weights and folded sizes must never reach a customer page.
 *
 * The lines of each order with their per-unit weight and folded size, each taken from the order
 * line (saved when the order was created) when it is there, else from the variant's CURRENT value
 * (older orders, or a variant that had none then), else null. An order whose variant was deleted
 * keeps only what was saved. Every id in `orderIds` gets an entry, empty when the order has no lines.
 */
export async function loadOrderLines(
  db: Db,
  orderIds: readonly number[],
): Promise<Map<number, OrderLine[]>> {
  const byOrder = new Map<number, OrderLine[]>(orderIds.map((id) => [id, []]));
  if (orderIds.length === 0) return byOrder;

  const rows = await db
    .select({
      orderId: orderItems.orderId,
      orderItemId: orderItems.id,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      quantity: orderItems.quantity,
      savedWeightOz: orderItems.weightOz,
      savedLengthIn: orderItems.lengthIn,
      savedWidthIn: orderItems.widthIn,
      savedHeightIn: orderItems.heightIn,
      currentWeightOz: variants.weightOz,
      currentLengthIn: variants.lengthIn,
      currentWidthIn: variants.widthIn,
      currentHeightIn: variants.heightIn,
    })
    .from(orderItems)
    .leftJoin(variants, eq(variants.id, orderItems.variantId))
    .where(inArray(orderItems.orderId, [...orderIds]))
    .orderBy(asc(orderItems.id));

  for (const row of rows) {
    byOrder.get(row.orderId)?.push({
      orderItemId: row.orderItemId,
      name: `${row.productName} (${row.variantLabel})`,
      quantity: row.quantity,
      weightOz: row.savedWeightOz ?? row.currentWeightOz,
      lengthIn: row.savedLengthIn ?? row.currentLengthIn,
      widthIn: row.savedWidthIn ?? row.currentWidthIn,
      heightIn: row.savedHeightIn ?? row.currentHeightIn,
    });
  }
  return byOrder;
}

/**
 * Only the lines (and quantities) that are coming back. `null` means the whole order. Lines that
 * are not on the order are ignored, and a quantity is never more than was ordered.
 */
export function selectReturned(
  lines: readonly OrderLine[],
  contents: readonly { orderItemId: number; quantity: number }[] | null,
): OrderLine[] {
  if (contents === null) return [...lines];
  return lines.flatMap((line) => {
    const wanted = contents
      .filter((entry) => entry.orderItemId === line.orderItemId)
      .reduce((sum, entry) => sum + entry.quantity, 0);
    const quantity = Math.min(wanted, line.quantity);
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}
