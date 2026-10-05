import "server-only";
import { and, count, desc, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import { orderItems, orders, type Db } from "@/lib/db";
import { SHIPPABLE_PAYMENT_STATUSES } from "@/lib/orders/status";
import type { OrderFilter } from "./schemas";

export const ORDERS_PER_PAGE = 25;

/** Unfulfilled and still payable: ready for a label. */
const toShipCondition = () =>
  and(
    eq(orders.fulfillmentStatus, "unfulfilled"),
    inArray(orders.paymentStatus, [...SHIPPABLE_PAYMENT_STATUSES]),
  );

function filterCondition(filter: OrderFilter): SQL | undefined {
  switch (filter) {
    case "attention":
      return eq(orders.needsAttention, true);
    case "to-ship":
      return toShipCondition();
    case "shipped":
      return eq(orders.fulfillmentStatus, "shipped");
    case "refunded":
      return inArray(orders.paymentStatus, ["refunded", "partially_refunded"]);
    case "all":
      return undefined;
  }
}

/** One page of orders, newest first. `hasNext` comes from fetching one extra row. */
export async function listOrders(db: Db, filter: OrderFilter, page: number) {
  const itemCount = sql<number>`(select coalesce(sum(${orderItems.quantity}), 0)::int from ${orderItems} where ${orderItems.orderId} = "orders"."id")`;
  const rows = await db
    .select({
      id: orders.id,
      createdAt: orders.createdAt,
      email: orders.email,
      customerName: orders.customerName,
      paymentStatus: orders.paymentStatus,
      fulfillmentStatus: orders.fulfillmentStatus,
      packagePresetId: orders.packagePresetId,
      needsAttention: orders.needsAttention,
      totalCents: orders.totalCents,
      itemCount,
    })
    .from(orders)
    .where(filterCondition(filter))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(ORDERS_PER_PAGE + 1)
    .offset((page - 1) * ORDERS_PER_PAGE);
  return { rows: rows.slice(0, ORDERS_PER_PAGE), hasNext: rows.length > ORDERS_PER_PAGE };
}

export async function getOrderForAdmin(db: Db, id: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, id));
  if (!order) return null;
  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, id))
    .orderBy(orderItems.id);
  return { order, items };
}

export async function dashboardCounts(db: Db) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const total = (condition: SQL | undefined) =>
    db
      .select({ n: count() })
      .from(orders)
      .where(condition)
      .then(([row]) => row.n);
  const [needsAttention, toShip, shippedLastWeek] = await Promise.all([
    total(eq(orders.needsAttention, true)),
    total(toShipCondition()),
    total(and(eq(orders.fulfillmentStatus, "shipped"), gte(orders.shippedAt, weekAgo))),
  ]);
  return { needsAttention, toShip, shippedLastWeek };
}
