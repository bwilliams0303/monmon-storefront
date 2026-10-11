import { afterAll, describe, expect, it } from "vitest";
import { createTestDb, databaseUrl, products, tag, type TestTx } from "@/lib/catalog/test-db";
import { customers, orders, reviews, type Db } from "@/lib/db";
import { canTransition, countReviewsByStatus, listReviews, moderateReview, REVIEW_STATUSES } from "./service";

describe("canTransition", () => {
  it("allows moving between different statuses (so mistakes can be undone) but not to the same one", () => {
    for (const from of REVIEW_STATUSES) {
      for (const to of REVIEW_STATUSES) {
        expect(canTransition(from, to)).toBe(from !== to);
      }
    }
  });
});

describe.skipIf(!databaseUrl)("review moderation (database)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function seedReview(tx: TestTx) {
    const t = tag();
    const [product] = await tx
      .insert(products)
      .values({ slug: `rev-${t}`, name: `Reviewed ${t}`, status: "active" })
      .returning();
    const [customer] = await tx
      .insert(customers)
      .values({ cognitoSub: `sub-${t}`, email: `buyer-${t}@example.com` })
      .returning();
    const [order] = await tx
      .insert(orders)
      .values({ stripeCheckoutSessionId: `cs_test_${t}`, email: customer.email, subtotalCents: 100, totalCents: 100 })
      .returning();
    const [review] = await tx
      .insert(reviews)
      .values({
        productId: product.id,
        customerId: customer.id,
        orderId: order.id,
        rating: 4,
        title: "Great",
        body: "Fits well",
      })
      .returning();
    return { product, customer, review };
  }

  it("starts pending, appears in the queue with product and customer, and can be approved then rejected", async () => {
    await inRollback(async (tx) => {
      const db = tx as unknown as Db;
      const { product, customer, review } = await seedReview(tx);
      expect(review.status).toBe("pending");

      const queue = await listReviews(db, "pending");
      expect(queue.find((r) => r.id === review.id)).toMatchObject({
        productName: product.name,
        customerEmail: customer.email,
        rating: 4,
        title: "Great",
      });
      expect((await countReviewsByStatus(db)).pending).toBeGreaterThanOrEqual(1);

      const approved = await moderateReview(db, review.id, "approved");
      expect(approved).toMatchObject({ status: "success", productSlug: product.slug });
      expect((await listReviews(db, "pending")).some((r) => r.id === review.id)).toBe(false);
      expect((await listReviews(db, "approved")).some((r) => r.id === review.id)).toBe(true);

      expect((await moderateReview(db, review.id, "approved")).status).toBe("error"); // already approved
      expect((await moderateReview(db, review.id, "rejected")).status).toBe("success"); // take it down again
      expect((await listReviews(db, "rejected")).some((r) => r.id === review.id)).toBe(true);
    });
  });

  it("reports a review that doesn't exist", async () => {
    await inRollback(async (tx) => {
      expect((await moderateReview(tx as unknown as Db, 2_000_000_000, "approved")).status).toBe("error");
    });
  });
});
