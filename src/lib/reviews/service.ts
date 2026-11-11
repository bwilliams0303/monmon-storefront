import "server-only";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import {
  customers,
  orderItems,
  orders,
  products,
  reviews,
  reviewStatus,
  variants,
  type Db,
} from "@/lib/db";
import type { FulfillmentStatus, PaymentStatus } from "@/lib/orders/status";
import { reviewInputSchema, REVIEWS_PER_PAGE } from "./schemas";

/**
 * Orders that count as a purchase: payment `paid` and not canceled. Partially or
 * fully refunded orders do not.
 */
export const reviewableOrderCondition = () =>
  and(eq(orders.paymentStatus, "paid"), ne(orders.fulfillmentStatus, "canceled"));

/** The same rule for an order row already in hand. */
export function isReviewableOrder(order: {
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
}): boolean {
  return order.paymentStatus === "paid" && order.fulfillmentStatus !== "canceled";
}

export type ReviewStatus = (typeof reviewStatus.enumValues)[number];

/**
 * The customer's earliest paid or shipped order containing a variant of this
 * product, or null when they never bought it. Guest orders (customer_id null)
 * never qualify.
 */
export async function findQualifyingOrderId(
  db: Pick<Db, "select">,
  customerId: number,
  productId: number,
): Promise<number | null> {
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .where(
      and(
        eq(orders.customerId, customerId),
        reviewableOrderCondition(),
        eq(variants.productId, productId),
      ),
    )
    .orderBy(asc(orders.id))
    .limit(1);
  return row?.id ?? null;
}

export type OwnReview = {
  id: number;
  rating: number;
  title: string;
  body: string;
  status: ReviewStatus;
};

export async function getCustomerReview(
  db: Pick<Db, "select">,
  customerId: number,
  productId: number,
): Promise<OwnReview | null> {
  const [row] = await db
    .select({
      id: reviews.id,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      status: reviews.status,
    })
    .from(reviews)
    .where(and(eq(reviews.customerId, customerId), eq(reviews.productId, productId)));
  return row ?? null;
}

export type ReviewSummary = { count: number; average: number };

/** Count and average of the approved reviews only. */
export async function getReviewSummary(
  db: Pick<Db, "select">,
  productId: number,
): Promise<ReviewSummary> {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      average: sql<string | null>`avg(${reviews.rating})`,
    })
    .from(reviews)
    .where(and(eq(reviews.productId, productId), eq(reviews.status, "approved")));
  return { count: row?.count ?? 0, average: row?.average ? Number(row.average) : 0 };
}

export type PublicReview = {
  id: number;
  rating: number;
  title: string;
  body: string;
  createdAt: Date;
  /** Customer's stored name; reduce with reviewerName() before showing. */
  customerName: string | null;
};

/** Approved reviews, newest first. `hasMore` says whether a later page exists. */
export async function listApprovedReviews(
  db: Pick<Db, "select">,
  productId: number,
  options: { page?: number; pageSize?: number } = {},
): Promise<{ items: PublicReview[]; hasMore: boolean }> {
  const pageSize = options.pageSize ?? REVIEWS_PER_PAGE;
  const page = Math.max(1, options.page ?? 1);
  const rows = await db
    .select({
      id: reviews.id,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      createdAt: reviews.createdAt,
      customerName: customers.name,
    })
    .from(reviews)
    .innerJoin(customers, eq(customers.id, reviews.customerId))
    .where(and(eq(reviews.productId, productId), eq(reviews.status, "approved")))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize);
  return { items: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export type ReviewTarget = {
  slug: string;
  /** Null until the customer reviews this product. */
  status: ReviewStatus | null;
};

/**
 * For the order detail page: which of this order's variants link to a product
 * the customer can review now (the order itself must be paid and not canceled), and
 * where they stand with it. Keyed by variant id.
 */
export async function getReviewTargets(
  db: Pick<Db, "select">,
  customerId: number,
  order: { id: number; paymentStatus: PaymentStatus; fulfillmentStatus: FulfillmentStatus },
): Promise<Map<number, ReviewTarget>> {
  const targets = new Map<number, ReviewTarget>();
  if (!isReviewableOrder(order)) return targets;

  const rows = await db
    .select({
      variantId: variants.id,
      slug: products.slug,
      status: reviews.status,
    })
    .from(orderItems)
    .innerJoin(variants, eq(variants.id, orderItems.variantId))
    .innerJoin(products, and(eq(products.id, variants.productId), eq(products.status, "active")))
    .leftJoin(
      reviews,
      and(eq(reviews.productId, products.id), eq(reviews.customerId, customerId)),
    )
    .where(eq(orderItems.orderId, order.id));
  for (const row of rows) targets.set(row.variantId, { slug: row.slug, status: row.status });
  return targets;
}

export type SubmitResult =
  | { status: "success"; message: string; productSlug: string }
  | { status: "error"; message: string; fieldErrors?: Record<string, string> };

/**
 * Creates or edits the customer's one review of a product. Everything is
 * checked here: input shape, an active product, and a qualifying order (picked
 * by the server, never by the client). Saving always sends the review back to
 * `pending`, including edits of approved or rejected reviews.
 */
export async function submitReview(
  db: Db,
  customerId: number | null,
  rawInput: unknown,
): Promise<SubmitResult> {
  if (customerId === null) return { status: "error", message: "Please sign in to leave a review." };

  const parsed = reviewInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      fieldErrors[key] ??= issue.message;
    }
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors };
  }
  const input = parsed.data;

  const [product] = await db
    .select({ slug: products.slug })
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.status, "active")));
  const orderId = product ? await findQualifyingOrderId(db, customerId, input.productId) : null;
  if (!product || orderId === null) {
    return { status: "error", message: "Only customers who bought this product can review it." };
  }

  await db
    .insert(reviews)
    .values({
      productId: input.productId,
      customerId,
      orderId,
      rating: input.rating,
      title: input.title,
      body: input.body,
      status: "pending",
    })
    .onConflictDoUpdate({
      target: [reviews.customerId, reviews.productId],
      set: {
        orderId,
        rating: input.rating,
        title: input.title,
        body: input.body,
        status: "pending",
      },
    });

  return {
    status: "success",
    message: "Thanks! Your review will appear once it has been approved.",
    productSlug: product.slug,
  };
}
