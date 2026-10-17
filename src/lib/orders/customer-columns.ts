import { getTableColumns } from "drizzle-orm";
import { orderItems, orders, type Order, type OrderItem } from "@/lib/db/schema";

// Weights and folded sizes are for admins and label buying only: a customer must never be sent them,
// in a page, a client component's props, an email or anything else. Everything that loads an order
// for a customer (the order page, the account pages, emails) selects these columns instead of the
// whole row, so the shipping data is never even read, and uses the types below so it cannot be used.

/** The order columns that are admin-only shipping data. */
const ADMIN_ONLY_ORDER_KEYS = ["actualWeightOz"] as const;
/** The order line columns that are admin-only shipping data. */
const ADMIN_ONLY_ITEM_KEYS = ["weightOz", "lengthIn", "widthIn", "heightIn"] as const;

/** An order as a customer may see it. */
export type CustomerOrder = Omit<Order, (typeof ADMIN_ONLY_ORDER_KEYS)[number]>;
/** An order line as a customer may see it. */
export type CustomerOrderItem = Omit<OrderItem, (typeof ADMIN_ONLY_ITEM_KEYS)[number]>;

function without<T extends object, K extends keyof T>(columns: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...columns };
  for (const key of keys) delete copy[key];
  return copy;
}

/** Use as `db.select(customerOrderColumns).from(orders)`. */
export const customerOrderColumns = without(getTableColumns(orders), ADMIN_ONLY_ORDER_KEYS);
/** Use as `db.select(customerOrderItemColumns).from(orderItems)`. */
export const customerOrderItemColumns = without(getTableColumns(orderItems), ADMIN_ONLY_ITEM_KEYS);
