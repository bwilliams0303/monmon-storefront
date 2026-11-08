import "server-only";
import { asc, inArray } from "drizzle-orm";
import { orderItems, orders, type Db } from "@/lib/db";
import type { PrintableOrder } from "./types";

/**
 * Loads the orders (with items) for the given ids, in the order of `ids`.
 * Ids that match no order are left out.
 */
export async function loadOrdersForPrint(db: Db, ids: number[]): Promise<PrintableOrder[]> {
  if (ids.length === 0) return [];
  const orderRows = await db
    .select({
      id: orders.id,
      createdAt: orders.createdAt,
      customerName: orders.customerName,
      shippingAddress: orders.shippingAddress,
      shippingRateName: orders.shippingRateName,
      shippingService: orders.shippingService,
      fulfillmentStatus: orders.fulfillmentStatus,
      labelUrl: orders.labelUrl,
    })
    .from(orders)
    .where(inArray(orders.id, ids));
  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      sku: orderItems.sku,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(inArray(orderItems.orderId, ids))
    .orderBy(asc(orderItems.id));

  const byId = new Map<number, PrintableOrder>(orderRows.map((row) => [row.id, { ...row, items: [] }]));
  for (const { orderId, ...item } of itemRows) byId.get(orderId)?.items.push(item);
  return ids.flatMap((id) => byId.get(id) ?? []);
}
