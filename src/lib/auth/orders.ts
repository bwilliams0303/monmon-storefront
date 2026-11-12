import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { int4IdFromString } from "@/lib/ids";
import { orderItems, orders, type Db } from "@/lib/db";

/** Newest first. Only this customer's orders. */
export async function listCustomerOrders(db: Db, customerId: number) {
  return db
    .select({
      id: orders.id,
      paymentStatus: orders.paymentStatus,
      fulfillmentStatus: orders.fulfillmentStatus,
      totalCents: orders.totalCents,
      currency: orders.currency,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.customerId, customerId))
    .orderBy(desc(orders.createdAt), desc(orders.id));
}

const orderIdSchema = int4IdFromString();

/**
 * One order with its items, or null when it does not exist OR belongs to
 * someone else (callers answer both with a 404 so ids cannot be probed).
 */
export async function getCustomerOrder(db: Db, customerId: number, rawId: unknown) {
  const id = orderIdSchema.safeParse(rawId);
  if (!id.success) return null;

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id.data), eq(orders.customerId, customerId)));
  if (!order) return null;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .orderBy(orderItems.id);
  return { order, items };
}
