import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { createTestDb, databaseUrl, products, tag, variants } from "@/lib/catalog/test-db";
import { customers, orderItems, orders, type Db } from "@/lib/db";

// The actions are the entry points a browser reaches, so their wiring is tested here: who may
// cancel which order, the rate limit, and that a late request is refused by the server whatever
// the page showed. The refund itself is the real code against a fake Stripe.
const held = vi.hoisted(() => ({
  db: null as unknown,
  customerId: 0,
  refundCreate: vi.fn(),
  rate: vi.fn(),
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
  consumeRateLimit: (...args: unknown[]) => held.rate(...args),
  waitText: () => "a minute",
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/auth/dal", () => ({
  requireCustomer: async () => ({ customer: { id: held.customerId } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import type { ActionState } from "@/lib/forms/action-state";
import { cancelGuestOrderAction, cancelOrderAction } from "./cancel-actions";

const MINUTE = 60 * 1000;
const IDLE: ActionState = { status: "idle", message: "" };

describe.skipIf(!databaseUrl)("the cancel actions (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const run = tag();
  const sessionPrefix = `cs_test_act_${run}_`;
  const slugPrefix = `test-act-${run}`;
  let counter = 0;

  held.db = testDb as unknown as Db;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `${slugPrefix}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  beforeEach(() => {
    held.refundCreate.mockReset();
    held.refundCreate.mockResolvedValue({ id: "re_test_act" });
    held.rate.mockReset();
    held.rate.mockResolvedValue({ allowed: true });
  });

  async function makeCustomer() {
    const [customer] = await testDb
      .insert(customers)
      .values({ cognitoSub: `${slugPrefix}-${++counter}`, email: `act-${run}-${counter}@example.com` })
      .returning();
    return customer;
  }

  async function makeOrder(options: { ageMinutes?: number; customerId?: number | null } = {}) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-p${n}`, name: `Action test ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `ACT-${run}-${n}`, size: "M", color: "Black", priceCents: 2500, stock: 3 })
      .returning();
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${n}`,
        stripePaymentIntentId: `pi_test_act_${run}_${n}`,
        email: "buyer@example.com",
        customerId: options.customerId ?? null,
        subtotalCents: 5000,
        totalCents: 5800,
        createdAt: new Date(Date.now() - (options.ageMinutes ?? 5) * MINUTE),
      })
      .returning();
    await testDb.insert(orderItems).values({
      orderId: order.id,
      variantId: variant.id,
      productName: "Test Tee",
      variantLabel: "Black / M",
      sku: variant.sku,
      unitPriceCents: 2500,
      quantity: 2,
    });
    return order;
  }

  const reload = async (id: number) => (await testDb.select().from(orders).where(eq(orders.id, id)))[0];
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };

  describe("a guest cancels with the private link", () => {
    it("cancels and refunds an order placed 5 minutes ago", async () => {
      const order = await makeOrder();

      const state = await cancelGuestOrderAction(IDLE, form({ token: order.viewToken }));

      expect(state.status).toBe("success");
      expect(state.message).toContain("Your order is canceled");
      expect(held.refundCreate).toHaveBeenCalledTimes(1);
      expect((await reload(order.id)).fulfillmentStatus).toBe("canceled");
    });

    it("refuses after the deadline, whatever the page showed, and refunds nothing", async () => {
      const order = await makeOrder({ ageMinutes: 61 });

      const state = await cancelGuestOrderAction(IDLE, form({ token: order.viewToken }));

      expect(state.status).toBe("error");

      expect(state.message).toBe("Cancellation is open for 1 hour after ordering, and that time has passed for this order.");
      expect(held.refundCreate).not.toHaveBeenCalled();
      expect((await reload(order.id)).fulfillmentStatus).toBe("unfulfilled");
    });

    it("will not cancel an account's order through its link", async () => {
      const customer = await makeCustomer();
      const order = await makeOrder({ customerId: customer.id });

      const state = await cancelGuestOrderAction(IDLE, form({ token: order.viewToken }));

      expect(state.status).toBe("error");

      expect(state.message).toContain("Please sign in");
      expect(held.refundCreate).not.toHaveBeenCalled();
    });

    it.each(["", "not-a-token", "5b1f4a0e-8f7a-4c58-9f3a-0d2a4c3b6e11"])("does not find %j", async (token) => {
      const state = await cancelGuestOrderAction(IDLE, form(token ? { token } : {}));
      expect(state.status).toBe("error");
      expect(state.message).toBe("That order could not be found.");
      expect(held.refundCreate).not.toHaveBeenCalled();
    });

    it("is rate limited per IP, before anything is refunded", async () => {
      const order = await makeOrder();
      held.rate.mockResolvedValue({ allowed: false, retryAfterSeconds: 90 });

      const state = await cancelGuestOrderAction(IDLE, form({ token: order.viewToken }));

      expect(state.status).toBe("error");

      expect(state.message).toContain("Too many attempts");
      expect(held.rate.mock.calls[0][1]).toBe("cancel-guest:203.0.113.9");
      expect(held.refundCreate).not.toHaveBeenCalled();
      expect((await reload(order.id)).cancelClaimedAt).toBeNull();
    });
  });

  describe("a signed-in customer cancels from the account", () => {
    it("cancels their own order", async () => {
      const customer = await makeCustomer();
      held.customerId = customer.id;
      const order = await makeOrder({ customerId: customer.id });

      const state = await cancelOrderAction(IDLE, form({ orderId: String(order.id) }));

      expect(state.status).toBe("success");
      expect(held.refundCreate).toHaveBeenCalledTimes(1);
      expect((await reload(order.id)).fulfillmentStatus).toBe("canceled");
      expect(held.rate.mock.calls[0][1]).toBe(`cancel-order:${customer.id}`);
    });

    it("cannot cancel someone else's order, or a guest order", async () => {
      const me = await makeCustomer();
      const other = await makeCustomer();
      held.customerId = me.id;
      const theirs = await makeOrder({ customerId: other.id });
      const guest = await makeOrder();

      for (const order of [theirs, guest]) {
        const state = await cancelOrderAction(IDLE, form({ orderId: String(order.id) }));
        expect(state.status).toBe("error");
        expect(state.message).toBe("That order could not be found.");
      }
      expect(held.refundCreate).not.toHaveBeenCalled();
    });

    it("refuses after the deadline", async () => {
      const customer = await makeCustomer();
      held.customerId = customer.id;
      const order = await makeOrder({ customerId: customer.id, ageMinutes: 90 });

      const state = await cancelOrderAction(IDLE, form({ orderId: String(order.id) }));

      expect(state.status).toBe("error");

      expect(state.message).toContain("that time has passed");
      expect(held.refundCreate).not.toHaveBeenCalled();
    });

    it("rejects a malformed order id", async () => {
      held.customerId = (await makeCustomer()).id;
      const state = await cancelOrderAction(IDLE, form({ orderId: "1 or 1=1" }));
      expect(state.status).toBe("error");
      expect(state.message).toBe("That order could not be found.");
    });
  });
});
