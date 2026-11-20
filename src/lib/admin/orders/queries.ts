import "server-only";
import { and, count, desc, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import { orderItems, orders, type Db } from "@/lib/db";
import { cancelableNow } from "@/lib/orders/cancel";
import { effectivePackage } from "@/lib/orders/package";
import { SHIPPABLE_PAYMENT_STATUSES } from "@/lib/orders/status";
import { listPackages } from "./packages";
import type { OrderFilter } from "./schemas";

export const ORDERS_PER_PAGE = 50;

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
    case "on-hold":
      return eq(orders.fulfillmentStatus, "on_hold");
    case "shipped":
      return eq(orders.fulfillmentStatus, "shipped");
    case "refunded":
      return inArray(orders.paymentStatus, ["refunded", "partially_refunded"]);
    case "all":
      return undefined;
  }
}

/**
 * One page of orders, newest first, with everything the orders list shows: the item
 * count (units), the checkout shipping option, whether a label was bought, and the
 * package that would be used (`packageId`/`packageName`, falling back to the default
 * preset; null only when no presets exist). `presets` is the full preset list for the
 * package pickers. `hasNext` comes from fetching one extra row.
 */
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
      shippingRateName: orders.shippingRateName,
      shippingService: orders.shippingService,
      hasLabel: sql<boolean>`${orders.shippoTransactionId} is not null`,
      canceledAt: orders.canceledAt,
      cancelClaimedAt: orders.cancelClaimedAt,
      // The customer's own cancel rule, by the database clock (label purchase in progress, oversold,
      // cancel claims and all), so the list never promises a cancel the customer cannot make.
      customerCanCancel: sql<boolean>`coalesce(${cancelableNow()}, false)`,
      itemCount,
    })
    .from(orders)
    .where(filterCondition(filter))
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(ORDERS_PER_PAGE + 1)
    .offset((page - 1) * ORDERS_PER_PAGE);
  const presets = await listPackages(db);
  return {
    rows: rows.slice(0, ORDERS_PER_PAGE).map((row) => {
      const preset = effectivePackage(row, presets);
      return { ...row, packageId: preset?.id ?? null, packageName: preset?.name ?? null };
    }),
    hasNext: rows.length > ORDERS_PER_PAGE,
    presets,
  };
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
