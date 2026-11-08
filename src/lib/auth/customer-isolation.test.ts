import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, like } from "drizzle-orm";
import { createTestDb, databaseUrl, products, tag, variants } from "@/lib/catalog/test-db";
import { customers, discountCodes, orderItems, orders, reviews, type Db } from "@/lib/db";
import type { Session } from "./session";

// Two real customers, A and B, go through the real entry points a browser reaches (the account
// pages and the customer server actions). The only things faked are the sign-in (`held.session`
// is who the server believes is signed in), Stripe, email and the rate limiter. The rule being
// proved: A can never read, cancel or review B's order, never sees B's store credit, and B's ids
// answer exactly like ids that do not exist.
const held = vi.hoisted(() => ({
  db: null as unknown,
  session: null as unknown,
  refundCreate: vi.fn(),
}));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => held.db,
}));
vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({
    refunds: { create: held.refundCreate },
    coupons: { create: vi.fn(), del: vi.fn() },
    promotionCodes: { create: vi.fn(), update: vi.fn(), list: vi.fn() },
  }),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: async () => ({ allowed: true }),
  waitText: () => "a minute",
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/auth/config", () => ({ authConfig: () => ({ adminEmails: [] }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
// The sign-in itself is the only thing replaced: the customer row still comes from the real upsert.
vi.mock("@/lib/auth/request-customer", async () => {
  const { upsertCustomer } = await import("./customer");
  return { upsertRequestCustomer: async (db: Db, session: Session) => upsertCustomer(db, session) };
});
vi.mock("@/lib/auth/dal", async () => {
  const { upsertCustomer } = await import("./customer");
  return {
    getSession: async () => held.session,
    requireCustomer: async () => {
      if (!held.session) throw new Error("NEXT_REDIRECT /auth/login");
      const session = held.session as Session;
      return { session, customer: await upsertCustomer(held.db as Db, session) };
    },
  };
});

import { IDLE as IDLE_REVIEW } from "@/lib/admin/catalog/parse";
import { listCustomerStoreCredit } from "@/lib/returns/credit";
import { cancelOrderAction } from "@/lib/orders/cancel-actions";
import { submitReviewAction } from "@/lib/reviews/actions";
import { getReviewTargets } from "@/lib/reviews/service";
import AccountPage from "@/app/account/page";
import OrderDetailPage from "@/app/account/orders/[id]/page";
import { getCustomerOrder, listCustomerOrders } from "./orders";

const IDLE = { error: null, message: null };

/** Everything the server would put in the page: the element tree's props (component types and React internals left out). */
const pageData = (element: unknown) =>
  JSON.stringify(element, (key, value) => (["type", "_owner", "_store"].includes(key) ? undefined : value));

describe.skipIf(!databaseUrl)("customer isolation: A against B (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const run = tag();
  const subPrefix = `iso-${run}-`;
  const sessionPrefix = `cs_test_iso_${run}_`;
  const slugPrefix = `test-iso-${run}`;
  const codePrefix = `ISO${run.toUpperCase()}`;
  let counter = 0;
  held.db = testDb as unknown as Db;

  const sessionFor = (n: number): Session => ({
    sub: `${subPrefix}${n}`,
    email: `iso-${run}-${n}@example.test`,
    emailVerified: true,
    name: `Person ${n}`,
    groups: [],
    identityProvider: "Cognito",
  });
  const signInAs = (customerNumber: number) => {
    held.session = sessionFor(customerNumber);
  };

  let a: { id: number };
  let b: { id: number };
  let bOrder: typeof orders.$inferSelect;
  let bProduct: { id: number };
  let bCode: string;
  let aOrder: typeof orders.$inferSelect;
  let guestOrder: typeof orders.$inferSelect;

  afterAll(async () => {
    await testDb.delete(discountCodes).where(like(discountCodes.code, `${codePrefix}%`));
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `${subPrefix}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  async function makeOrder(customerId: number | null, label: string) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Isolation product ${label}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `ISO-${run}-${n}`, size: "M", color: "Black", priceCents: 2500, stock: 3 })
      .returning();
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${n}`,
        stripePaymentIntentId: `pi_test_iso_${run}_${n}`,
        email: `buyer-${label}-${run}@example.test`,
        customerId,
        customerName: `Buyer ${label}`,
        shippingAddress: { name: `Buyer ${label}`, line1: `${n} Secret Street`, city: "Orem", state: "UT", postalCode: "84057" },
        subtotalCents: 5000,
        totalCents: 5800,
        createdAt: new Date(Date.now() - 5 * 60 * 1000),
      })
      .returning();
    await testDb.insert(orderItems).values({
      orderId: order.id,
      variantId: variant.id,
      productName: `Isolation product ${label}`,
      variantLabel: "Black / M",
      sku: variant.sku,
      unitPriceCents: 2500,
      quantity: 2,
    });
    return { order, product };
  }

  beforeEach(async () => {
    held.refundCreate.mockReset();
    held.refundCreate.mockResolvedValue({ id: "re_test_iso" });
    if (a) return;

    // The customers are created through the real sign-in code, like a real first visit.
    const { upsertCustomer } = await import("./customer");
    a = await upsertCustomer(testDb as unknown as Db, sessionFor(1));
    b = await upsertCustomer(testDb as unknown as Db, sessionFor(2));
    const mineA = await makeOrder(a.id, "a");
    aOrder = mineA.order;
    const theirs = await makeOrder(b.id, "b");
    bOrder = theirs.order;
    bProduct = theirs.product;
    guestOrder = (await makeOrder(null, "guest")).order;

    bCode = `${codePrefix}B1`;
    await testDb.insert(discountCodes).values({
      code: bCode,
      kind: "store_credit",
      amountOffCents: 1234,
      sourceOrderId: bOrder.id,
    });
    await testDb.insert(discountCodes).values({
      code: `${codePrefix}A1`,
      kind: "store_credit",
      amountOffCents: 500,
      sourceOrderId: aOrder.id,
    });
  });

  const reload = async (id: number) => (await testDb.select().from(orders).where(eq(orders.id, id)))[0];
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };

  describe("reading", () => {
    it("A's order list holds A's orders only", async () => {
      const list = await listCustomerOrders(testDb as unknown as Db, a.id);
      expect(list.map((o) => o.id)).toEqual([aOrder.id]);
    });

    it("B's order, a guest order and a missing order all answer the same way", async () => {
      const db = testDb as unknown as Db;
      const missing = await getCustomerOrder(db, a.id, "2147483646");
      expect(missing).toBeNull();
      expect(await getCustomerOrder(db, a.id, String(bOrder.id))).toEqual(missing);
      expect(await getCustomerOrder(db, a.id, String(guestOrder.id))).toEqual(missing);
    });

    it("A cannot open B's order page: 404, exactly like an order that does not exist", async () => {
      signInAs(1);
      const open = (id: string) => OrderDetailPage({ params: Promise.resolve({ id }) } as never);
      const missing = await open("2147483646").catch((error: Error) => error.message);
      expect(missing).toBe("NEXT_NOT_FOUND");
      expect(await open(String(bOrder.id)).catch((error: Error) => error.message)).toBe(missing);
      expect(await open(String(guestOrder.id)).catch((error: Error) => error.message)).toBe(missing);
      // ... while their own order opens.
      await expect(open(String(aOrder.id))).resolves.toBeTruthy();
    });

    it("the order page for a signed-out visitor sends them to sign in and renders nothing", async () => {
      held.session = null;
      await expect(
        OrderDetailPage({ params: Promise.resolve({ id: String(bOrder.id) }) } as never),
      ).rejects.toThrow(/NEXT_REDIRECT \/auth\/login/);
      await expect(AccountPage()).rejects.toThrow(/NEXT_REDIRECT \/auth\/login/);
    });

    it("what A's pages produce holds nothing of B's: no email, name, address, order number or credit code", async () => {
      signInAs(1);
      const account = pageData(await AccountPage());
      const detail = pageData(
        await OrderDetailPage({ params: Promise.resolve({ id: String(aOrder.id) }) } as never),
      );
      for (const output of [account, detail]) {
        expect(output).not.toContain("buyer-b-");
        expect(output).not.toContain(sessionFor(2).email);
        expect(output).not.toContain("Buyer b");
        expect(output).not.toContain("Person 2");
        expect(output).not.toContain(bCode);
        expect(output).not.toContain(bOrder.viewToken);
      }
      expect(account).toContain(sessionFor(1).email);
      expect(account).toContain(`${codePrefix}A1`);
    });

    it("store credit lists only the codes issued for A's own orders", async () => {
      const db = testDb as unknown as Db;
      const mine = await listCustomerStoreCredit(db, a.id);
      expect(mine.map((c) => c.code)).toEqual([`${codePrefix}A1`]);
      expect((await listCustomerStoreCredit(db, b.id)).map((c) => c.code)).toEqual([bCode]);
    });

    it("review links on A's pages never reveal where B stands with a product", async () => {
      const db = testDb as unknown as Db;
      await testDb.insert(reviews).values({
        productId: bProduct.id,
        customerId: b.id,
        orderId: bOrder.id,
        rating: 1,
        title: "private-b-title",
        body: "private-b-body",
        status: "approved",
      });
      // Even handed B's order directly, A's targets only carry A's own review state (none).
      const targets = await getReviewTargets(db, a.id, bOrder);
      expect([...targets.values()].every((target) => target.status === null)).toBe(true);
    });
  });

  describe("changing", () => {
    it("A cannot cancel B's order: nothing is refunded, B's order is untouched", async () => {
      signInAs(1);
      const before = await reload(bOrder.id);
      const state = await cancelOrderAction(IDLE, form({ orderId: String(bOrder.id) }));
      expect(state.error).toBe("That order could not be found.");
      expect(held.refundCreate).not.toHaveBeenCalled();
      expect(await reload(bOrder.id)).toEqual(before);
    });

    it("a customer id sent in the form is ignored: the signed-in customer decides", async () => {
      signInAs(1);
      const state = await cancelOrderAction(
        IDLE,
        form({ orderId: String(bOrder.id), customerId: String(b.id), customer_id: String(b.id) }),
      );
      expect(state.error).toBe("That order could not be found.");
      expect(held.refundCreate).not.toHaveBeenCalled();
    });

    it("a signed-out request to cancel does nothing", async () => {
      held.session = null;
      await expect(cancelOrderAction(IDLE, form({ orderId: String(aOrder.id) }))).rejects.toThrow(
        /NEXT_REDIRECT/,
      );
      expect(held.refundCreate).not.toHaveBeenCalled();
      expect((await reload(aOrder.id)).canceledAt).toBeNull();
    });

    it("A cannot review a product only B bought, even naming B as the author", async () => {
      signInAs(1);
      const state = await submitReviewAction(
        IDLE_REVIEW,
        form({
          productId: String(bProduct.id),
          customerId: String(b.id),
          orderId: String(bOrder.id),
          rating: "5",
          title: "Great",
          body: "A review body that is long enough.",
        }),
      );
      expect(state.status).toBe("error");
      const rows = await testDb
        .select()
        .from(reviews)
        .where(inArray(reviews.customerId, [a.id, b.id]));
      expect(rows.some((row) => row.customerId === a.id)).toBe(false);
      // B's own review (made by the earlier test or not at all) was not overwritten by A.
      expect(rows.filter((row) => row.customerId === b.id).every((row) => row.title !== "Great")).toBe(true);
    });

    it("a signed-out visitor cannot review", async () => {
      held.session = null;
      const state = await submitReviewAction(
        IDLE_REVIEW,
        form({ productId: String(bProduct.id), rating: "5", title: "Hi", body: "A review body that is long enough." }),
      );
      expect(state.status).toBe("error");
      expect(state.message).toMatch(/sign in/i);
    });
  });
});
