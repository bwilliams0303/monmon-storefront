import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { customers, images, orderItems, orders, variants, type Db, type Order } from "@/lib/db";
import {
  customerOrderColumns,
  customerOrderItemColumns,
  type CustomerOrder,
  type CustomerOrderItem,
} from "@/lib/orders/customer-columns";
import { emailImageUrl } from "@/lib/images/email-url";
import { absoluteUrl } from "@/lib/site";

/** `url` is the stored WebP (the site); `jpegUrl` the JPEG copy for emails (Outlook desktop cannot show WebP). */
export type OrderItemImage = { url: string; alt: string; jpegUrl?: string };
// Customer-facing, so these carry no weights or folded sizes (see customer-columns.ts).
export type OrderViewItem = CustomerOrderItem & { image: OrderItemImage | null };
export type OrderView = { order: CustomerOrder; items: OrderViewItem[] };

const tokenSchema = z.uuid();

/**
 * The picture for each order line: the variant's own image, else the product's first image
 * (by position), else null. The URL is absolute (emails need that) and the 400px size,
 * which is sharp enough for an 80px thumbnail on a 2x screen.
 */
export async function attachItemImages(
  db: Db,
  items: readonly CustomerOrderItem[],
): Promise<OrderViewItem[]> {
  const variantIds = [...new Set(items.flatMap((item) => (item.variantId ? [item.variantId] : [])))];
  if (variantIds.length === 0) return items.map((item) => ({ ...item, image: null }));

  const variantRows = await db
    .select({ id: variants.id, productId: variants.productId })
    .from(variants)
    .where(inArray(variants.id, variantIds));
  const productIdByVariant = new Map(variantRows.map((row) => [row.id, row.productId]));
  const productIds = [...new Set(productIdByVariant.values())];
  if (productIds.length === 0) return items.map((item) => ({ ...item, image: null }));

  const imageRows = await db
    .select()
    .from(images)
    .where(inArray(images.productId, productIds))
    .orderBy(asc(images.position), asc(images.id));

  const toImage = (row: (typeof imageRows)[number]): OrderItemImage => ({
    url: absoluteUrl(row.url400),
    alt: row.alt,
    jpegUrl: emailImageUrl(row.id),
  });

  return items.map((item) => {
    const productId = item.variantId ? productIdByVariant.get(item.variantId) : undefined;
    if (productId === undefined) return { ...item, image: null };
    const own = imageRows.find((row) => row.variantId === item.variantId);
    // Prefer a product-wide picture over another colour's picture.
    const fallback =
      imageRows.find((row) => row.productId === productId && row.variantId === null) ??
      imageRows.find((row) => row.productId === productId);
    const chosen = own ?? fallback;
    return { ...item, image: chosen ? toImage(chosen) : null };
  });
}

/** One order with its items and pictures by id (for emails and admin previews). */
export async function getOrderView(db: Db, orderId: number): Promise<OrderView | null> {
  const [order] = await db.select(customerOrderColumns).from(orders).where(eq(orders.id, orderId));
  if (!order) return null;
  return { order, items: await loadItems(db, order.id) };
}

async function loadItems(db: Db, orderId: number): Promise<OrderViewItem[]> {
  const items = await db
    .select(customerOrderItemColumns)
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.id);
  return attachItemImages(db, items);
}

/**
 * The order behind a private link token. A malformed token and an unknown token both
 * return null, so the page answers them the same way and tokens cannot be probed.
 */
export async function getOrderByViewToken(db: Db, rawToken: unknown): Promise<OrderView | null> {
  const token = tokenSchema.safeParse(rawToken);
  if (!token.success) return null;
  const [order] = await db
    .select(customerOrderColumns)
    .from(orders)
    .where(eq(orders.viewToken, token.data));
  if (!order) return null;
  return { order, items: await loadItems(db, order.id) };
}

/**
 * True when the signed-in visitor (by Cognito `sub`) is the customer the order belongs to.
 * Looks the customer up without creating one: viewing a link must not change anything.
 */
export async function sessionOwnsOrder(
  db: Db,
  session: { sub: string },
  order: Pick<Order, "customerId">,
): Promise<boolean> {
  if (order.customerId === null) return false;
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.cognitoSub, session.sub));
  return customer?.id === order.customerId;
}
