import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { fail, ok, type ActionState } from "@/lib/admin/catalog/parse";
import { customers, products, reviews, reviewStatus, type Db } from "@/lib/db";
import type { ReviewStatus } from "@/lib/reviews/service";

export type { ReviewStatus };

export const REVIEW_STATUSES: readonly ReviewStatus[] = reviewStatus.enumValues;

/** Any review can be moved to any other status (so a mistake can be undone), but not to itself. */
export function canTransition(from: ReviewStatus, to: ReviewStatus): boolean {
  return from !== to;
}

export type ReviewRow = {
  id: number;
  status: ReviewStatus;
  rating: number;
  title: string;
  body: string;
  createdAt: Date;
  productId: number;
  productName: string;
  productSlug: string;
  customerEmail: string;
};

export async function listReviews(db: Db, status: ReviewStatus): Promise<ReviewRow[]> {
  return db
    .select({
      id: reviews.id,
      status: reviews.status,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      createdAt: reviews.createdAt,
      productId: products.id,
      productName: products.name,
      productSlug: products.slug,
      customerEmail: customers.email,
    })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .innerJoin(customers, eq(customers.id, reviews.customerId))
    .where(eq(reviews.status, status))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(200);
}

export async function countReviewsByStatus(db: Db): Promise<Record<ReviewStatus, number>> {
  const rows = await db.select({ status: reviews.status }).from(reviews);
  const counts: Record<ReviewStatus, number> = { pending: 0, approved: 0, rejected: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

export type ModerationResult = ActionState & { productSlug?: string };

/** Moves a review to `to`. The update is conditional on the status we read, so two admins can't clash silently. */
export async function moderateReview(
  db: Db,
  reviewId: number,
  to: ReviewStatus,
): Promise<ModerationResult> {
  const [row] = await db
    .select({ status: reviews.status, productSlug: products.slug })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .where(eq(reviews.id, reviewId));
  if (!row) return fail("That review no longer exists.");
  if (!canTransition(row.status, to)) {
    return fail(`That review is already ${row.status}.`);
  }

  const updated = await db
    .update(reviews)
    .set({ status: to })
    .where(and(eq(reviews.id, reviewId), eq(reviews.status, row.status)))
    .returning({ id: reviews.id });
  if (updated.length === 0) {
    return fail("Someone else just changed this review. Reload the page to see it.");
  }

  const label = to === "approved" ? "Approved. It now shows on the product page." : to === "rejected" ? "Rejected. It won't be shown." : "Moved back to waiting for review.";
  return { ...ok(label), productSlug: row.productSlug };
}
