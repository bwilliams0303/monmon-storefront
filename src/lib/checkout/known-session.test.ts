import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { like } from "drizzle-orm";
import { createTestDb, databaseUrl, products, stockHolds, tag, variants } from "@/lib/catalog/test-db";
import { orders, type Db } from "@/lib/db";
import { CHECKOUT_LOOKUP_LIMIT } from "@/lib/rate-limit/limits";
import { fakeCheckoutSession } from "@/lib/orders/test-utils";

const consumeRateLimit = vi.fn();
let dbForGate: Db;
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => dbForGate,
}));
vi.mock("@/lib/rate-limit/client-ip", () => ({ getClientIp: async () => "203.0.113.9" }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));

import { isKnownCheckoutSession, mayLookUpCheckoutSession } from "./known-session";

describe.skipIf(!databaseUrl)("known checkout sessions (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const prefix = `cs_test_known${run}`;
  const slug = `test-known-${run}`;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${prefix}%`));
    await testDb.delete(products).where(like(products.slug, `${slug}%`));
    await pool.end();
  });

  beforeEach(() => {
    dbForGate = db;
    consumeRateLimit.mockReset();
    consumeRateLimit.mockResolvedValue({ allowed: true });
  });

  async function makeHold(sessionId: string | null) {
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slug}-${Math.random().toString(36).slice(2, 8)}`, name: "Known", status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({ productId: product.id, sku: `KN-${run}-${Math.random().toString(36).slice(2, 8)}`, size: "M", color: "Black", priceCents: 1000, stock: 5 })
      .returning();
    await testDb.insert(stockHolds).values({
      variantId: variant.id,
      quantity: 1,
      expiresAt: new Date(Date.now() - 60_000),
      status: "released",
      stripeCheckoutSessionId: sessionId,
    });
    return variant;
  }

  it("knows a session that has a hold, even a released or expired one", async () => {
    await makeHold(`${prefix}hold0000000`);
    expect(await isKnownCheckoutSession(db, `${prefix}hold0000000`)).toBe(true);
  });

  it("knows a session that has an order", async () => {
    const variant = await makeHold(null);
    const sessionId = `${prefix}order000000`;
    const fake = fakeCheckoutSession({ id: sessionId, lines: [{ variantId: variant.id, quantity: 1 }] });
    const { createOrder } = await import("@/lib/orders/create");
    const { buildOrderDraft } = await import("@/lib/orders/session");
    await createOrder(buildOrderDraft(fake.session, fake.lines), db);
    expect(await isKnownCheckoutSession(db, sessionId)).toBe(true);
  });

  it("does not know a well-formed id we never issued", async () => {
    expect(await isKnownCheckoutSession(db, `${prefix}nobody00000`)).toBe(false);
  });

  it("the gate refuses an unknown id without spending a rate-limit slot", async () => {
    expect(await mayLookUpCheckoutSession(`${prefix}nobody11111`)).toBe(false);
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });

  it("the gate lets a known id through under the per-IP limit, and refuses once limited", async () => {
    await makeHold(`${prefix}gate0000000`);
    expect(await mayLookUpCheckoutSession(`${prefix}gate0000000`)).toBe(true);
    expect(consumeRateLimit).toHaveBeenCalledWith(db, "checkout-lookup:203.0.113.9", CHECKOUT_LOOKUP_LIMIT);

    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    expect(await mayLookUpCheckoutSession(`${prefix}gate0000000`)).toBe(false);
  });
});
