import { afterAll, describe, expect, it } from "vitest";
import {
  createTestDb,
  databaseUrl,
  products,
  tag,
  variants,
  type TestTx,
} from "@/lib/catalog/test-db";
import { customers, orderItems, orders, reviews, type Db } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import {
  findQualifyingOrderId,
  getCustomerReview,
  getReviewSummary,
  getReviewTargets,
  listApprovedReviews,
  submitReview,
} from "./service";

// The old single-status scenarios, as the (payment, fulfillment) pair an order now has.
const ORDER_STATES = {
  paid: { paymentStatus: "paid", fulfillmentStatus: "unfulfilled" },
  shipped: { paymentStatus: "paid", fulfillmentStatus: "shipped" },
  refunded: { paymentStatus: "refunded", fulfillmentStatus: "canceled" },
  partially_refunded: { paymentStatus: "partially_refunded", fulfillmentStatus: "shipped" },
  canceled: { paymentStatus: "paid", fulfillmentStatus: "canceled" },
} as const;
type OrderStatus = keyof typeof ORDER_STATES;

describe.skipIf(!databaseUrl)("verified-purchase reviews (database)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  async function seedProduct(tx: TestTx, suffix = "") {
    const t = tag();
    const [product] = await tx
      .insert(products)
      .values({ slug: `rv-${t}${suffix}`, name: `Reviewed ${t}`, status: "active" })
      .returning();
    const [variant] = await tx
      .insert(variants)
      .values({ productId: product.id, sku: `SKU-${t}${suffix}`, size: "M", color: "Black", priceCents: 2800 })
      .returning();
    return { product, variant };
  }

  async function seedCustomer(tx: TestTx, name: string | null = null) {
    const t = tag();
    const [customer] = await tx
      .insert(customers)
      .values({ cognitoSub: `sub-${t}`, email: `buyer-${t}@example.com`, name })
      .returning();
    return customer;
  }

  async function seedOrder(
    tx: TestTx,
    options: { customerId: number | null; email?: string; status: OrderStatus; variantId: number },
  ) {
    const t = tag();
    const [order] = await tx
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_${t}`,
        email: options.email ?? `buyer-${t}@example.com`,
        customerId: options.customerId,
        ...ORDER_STATES[options.status],
        subtotalCents: 2800,
        totalCents: 2800,
      })
      .returning();
    await tx.insert(orderItems).values({
      orderId: order.id,
      variantId: options.variantId,
      productName: "Tee",
      variantLabel: "Black / M",
      sku: `X-${t}`,
      unitPriceCents: 2800,
      quantity: 1,
    });
    return order;
  }

  const valid = (productId: number, overrides: Record<string, string> = {}) => ({
    productId: String(productId),
    rating: "4",
    title: "Nice tee",
    body: "Fits well and washes fine.",
    ...overrides,
  });

  describe("eligibility", () => {
    it.each(Object.keys(ORDER_STATES) as OrderStatus[])(
      "a %s order qualifies only when paid and not canceled",
      async (state) => {
        await inRollback(async (tx) => {
          const { product, variant } = await seedProduct(tx);
          const customer = await seedCustomer(tx);
          const order = await seedOrder(tx, { customerId: customer.id, status: state, variantId: variant.id });
          const eligible = state === "paid" || state === "shipped";
          expect(await findQualifyingOrderId(tx as unknown as Db, customer.id, product.id)).toBe(
            eligible ? order.id : null,
          );
        });
      },
    );

    it("no order: not eligible", async () => {
      await inRollback(async (tx) => {
        const { product } = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        expect(await findQualifyingOrderId(tx as unknown as Db, customer.id, product.id)).toBeNull();
      });
    });

    it("paid and shipped orders qualify; refunded, partially refunded and canceled do not", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const expected: Record<OrderStatus, boolean> = {
          paid: true,
          shipped: true,
          refunded: false,
          partially_refunded: false,
          canceled: false,
        };
        for (const [status, eligible] of Object.entries(expected) as [OrderStatus, boolean][]) {
          const { product, variant } = await seedProduct(tx);
          const customer = await seedCustomer(tx);
          const order = await seedOrder(tx, { customerId: customer.id, status, variantId: variant.id });
          expect(await findQualifyingOrderId(db, customer.id, product.id), status).toBe(
            eligible ? order.id : null,
          );
        }
      });
    });

    it("another customer's order and an unlinked guest order do not qualify", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const buyer = await seedCustomer(tx);
        const stranger = await seedCustomer(tx);
        await seedOrder(tx, { customerId: buyer.id, status: "paid", variantId: variant.id });
        // Guest order with the stranger's email, but not linked to their account.
        await seedOrder(tx, {
          customerId: null,
          email: stranger.email,
          status: "paid",
          variantId: variant.id,
        });
        expect(await findQualifyingOrderId(db, stranger.id, product.id)).toBeNull();
        expect(await findQualifyingOrderId(db, buyer.id, product.id)).not.toBeNull();
      });
    });

    it("an order for a different product does not qualify", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product } = await seedProduct(tx);
        const other = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: other.variant.id });
        expect(await findQualifyingOrderId(db, customer.id, product.id)).toBeNull();
      });
    });
  });

  describe("submitReview", () => {
    it("creates a pending review for a verified purchaser, picking the order itself", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        const order = await seedOrder(tx, { customerId: customer.id, status: "shipped", variantId: variant.id });

        // A crafted orderId in the request is ignored.
        const result = await submitReview(db, customer.id, { ...valid(product.id), orderId: "999999" });
        expect(result).toMatchObject({ status: "success", productSlug: product.slug });

        const saved = await getCustomerReview(db, customer.id, product.id);
        expect(saved).toMatchObject({ rating: 4, title: "Nice tee", status: "pending" });
        const [row] = await tx.select().from(reviews).where(eq(reviews.id, saved!.id));
        expect(row.orderId).toBe(order.id);
      });
    });

    it("refuses non-purchasers, refunded buyers and missing customers, writing nothing", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const nobody = await seedCustomer(tx);
        const refunded = await seedCustomer(tx);
        await seedOrder(tx, { customerId: refunded.id, status: "refunded", variantId: variant.id });

        for (const customerId of [nobody.id, refunded.id]) {
          expect(await submitReview(db, customerId, valid(product.id))).toMatchObject({ status: "error" });
        }
        expect(await submitReview(db, null, valid(product.id))).toMatchObject({ status: "error" });
        expect(await tx.select().from(reviews).where(eq(reviews.productId, product.id))).toHaveLength(0);
      });
    });

    it("refuses a product that does not exist or is not active", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: variant.id });
        await tx.update(products).set({ status: "draft" }).where(eq(products.id, product.id));
        expect((await submitReview(db, customer.id, valid(product.id))).status).toBe("error");
        expect((await submitReview(db, customer.id, valid(2_000_000_000))).status).toBe("error");
      });
    });

    it("keeps one review per customer and product; editing resets it to pending", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: variant.id });

        await submitReview(db, customer.id, valid(product.id));
        const first = await getCustomerReview(db, customer.id, product.id);
        await tx.update(reviews).set({ status: "approved" }).where(eq(reviews.id, first!.id));

        const edit = await submitReview(db, customer.id, valid(product.id, { rating: "2", body: "Shrunk in the wash." }));
        expect(edit.status).toBe("success");

        const all = await tx
          .select()
          .from(reviews)
          .where(and(eq(reviews.customerId, customer.id), eq(reviews.productId, product.id)));
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({ id: first!.id, rating: 2, body: "Shrunk in the wash.", status: "pending" });

        // A rejected review goes back to pending when edited, too.
        await tx.update(reviews).set({ status: "rejected" }).where(eq(reviews.id, first!.id));
        await submitReview(db, customer.id, valid(product.id));
        expect((await getCustomerReview(db, customer.id, product.id))?.status).toBe("pending");
      });
    });

    it("rejects invalid input without touching the database", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: variant.id });

        const bad = [
          valid(product.id, { rating: "6" }),
          valid(product.id, { rating: "0" }),
          valid(product.id, { rating: "" }),
          valid(product.id, { body: "short" }),
          valid(product.id, { title: "x".repeat(121) }),
          valid(product.id, { body: "x".repeat(5001) }),
          valid(product.id, { productId: "abc" }),
        ];
        for (const input of bad) {
          expect((await submitReview(db, customer.id, input)).status).toBe("error");
        }
        expect(await submitReview(db, customer.id, "nonsense")).toMatchObject({ status: "error" });
        expect(await getCustomerReview(db, customer.id, product.id)).toBeNull();
      });
    });
  });

  describe("reading reviews", () => {
    it("shows only approved reviews, newest first, with count and average", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        const mk = async (status: "pending" | "approved" | "rejected", rating: number, name: string | null, at: string) => {
          const customer = await seedCustomer(tx, name);
          const order = await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: variant.id });
          await tx.insert(reviews).values({
            productId: product.id,
            customerId: customer.id,
            orderId: order.id,
            rating,
            title: `t${rating}`,
            body: "A perfectly fine body.",
            status,
            createdAt: new Date(at),
          });
        };
        await mk("approved", 5, "Ana Lopez", "2026-01-01T00:00:00Z");
        await mk("approved", 4, null, "2026-02-01T00:00:00Z");
        await mk("pending", 1, "Pen Ding", "2026-03-01T00:00:00Z");
        await mk("rejected", 1, "Rey Jected", "2026-04-01T00:00:00Z");

        const { items, hasMore } = await listApprovedReviews(db, product.id);
        expect(items.map((r) => r.rating)).toEqual([4, 5]);
        expect(hasMore).toBe(false);

        // (5 + 4) / 2: pending and rejected are not counted.
        expect(await getReviewSummary(db, product.id)).toEqual({ count: 2, average: 4.5 });
      });
    });

    it("has a zero summary when nothing is approved, and paginates beyond a page", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const { product, variant } = await seedProduct(tx);
        expect(await getReviewSummary(db, product.id)).toEqual({ count: 0, average: 0 });

        for (let i = 0; i < 3; i++) {
          const customer = await seedCustomer(tx);
          const order = await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: variant.id });
          await tx.insert(reviews).values({
            productId: product.id,
            customerId: customer.id,
            orderId: order.id,
            rating: 3,
            body: `Body ${i} is long enough`,
            status: "approved",
          });
        }
        const first = await listApprovedReviews(db, product.id, { pageSize: 2 });
        expect(first.items).toHaveLength(2);
        expect(first.hasMore).toBe(true);
        const second = await listApprovedReviews(db, product.id, { pageSize: 2, page: 2 });
        expect(second.items).toHaveLength(1);
        expect(second.hasMore).toBe(false);
      });
    });
  });

  describe("order detail links", () => {
    it("offers a link only on reviewable orders and reports the review status", async () => {
      await inRollback(async (tx) => {
        const db = tx as unknown as Db;
        const a = await seedProduct(tx);
        const b = await seedProduct(tx);
        const customer = await seedCustomer(tx);
        const order = await seedOrder(tx, { customerId: customer.id, status: "paid", variantId: a.variant.id });
        await tx.insert(orderItems).values({
          orderId: order.id,
          variantId: b.variant.id,
          productName: "Hat",
          variantLabel: "Black / M",
          sku: `H-${tag()}`,
          unitPriceCents: 1000,
          quantity: 1,
        });
        await submitReview(db, customer.id, valid(a.product.id));

        const targets = await getReviewTargets(db, customer.id, order);
        expect(targets.get(a.variant.id)).toEqual({ slug: a.product.slug, status: "pending" });
        expect(targets.get(b.variant.id)).toEqual({ slug: b.product.slug, status: null });

        expect((await getReviewTargets(db, customer.id, { id: order.id, ...ORDER_STATES.refunded })).size).toBe(0);
        expect((await getReviewTargets(db, customer.id, { id: order.id, ...ORDER_STATES.canceled })).size).toBe(0);
      });
    });
  });
});
