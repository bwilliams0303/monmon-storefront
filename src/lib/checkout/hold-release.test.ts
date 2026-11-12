import { afterAll, describe, expect, it, vi } from "vitest";
import { eq, like, sql } from "drizzle-orm";
import {
  createTestDb,
  databaseUrl,
  products,
  stockHolds,
  tag,
  variants,
} from "@/lib/catalog/test-db";
import { orders, type Db } from "@/lib/db";
import { processCheckoutSession } from "@/lib/orders/process";
import { fakeCheckoutSession, fakeOrdersStripe } from "@/lib/orders/test-utils";
import { releaseHoldsBySession } from "./hold-release.ts";

// Never issue real thank-you codes (same reason as orders.test.ts).
vi.mock("@/lib/discounts/one-time", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discounts/one-time")>()),
  issueThankYouCode: vi.fn(async () => null),
}));

// Commits real rows (the oversold case runs a real transaction); tagged and deleted in afterAll.
describe.skipIf(!databaseUrl)("releaseHoldsBySession (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const slugPrefix = `test-holdrel-${run}`;
  const sessionPrefix = `cs_test_holdrel_${run}_`;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await testDb.delete(products).where(like(products.slug, `${slugPrefix}%`));
    await pool.end();
  });

  let counter = 0;
  const nextSession = () => `${sessionPrefix}${++counter}`;

  async function makeVariant(stock: number) {
    const n = ++counter;
    const [product] = await testDb
      .insert(products)
      .values({ slug: `${slugPrefix}-${n}`, name: `Hold release ${n}`, status: "active" })
      .returning();
    const [variant] = await testDb
      .insert(variants)
      .values({
        productId: product.id,
        sku: `HR-${run}-${n}`,
        size: "M",
        color: "Black",
        priceCents: 2500,
        stock,
      })
      .returning();
    return variant;
  }

  async function makeHold(
    variantId: number,
    sessionId: string | null,
    status: "active" | "released" | "converted" = "active",
  ) {
    const [hold] = await testDb
      .insert(stockHolds)
      .values({
        variantId,
        quantity: 1,
        stripeCheckoutSessionId: sessionId,
        status,
        expiresAt: sql`now() + interval '10 minutes'`,
      })
      .returning();
    return hold;
  }

  const statusOf = async (holdId: number) =>
    (await testDb.select().from(stockHolds).where(eq(stockHolds.id, holdId)))[0].status;

  it("releases only the active holds of that session", async () => {
    const variant = await makeVariant(5);
    const mine = nextSession();
    const other = nextSession();
    const activeA = await makeHold(variant.id, mine);
    const activeB = await makeHold(variant.id, mine);
    const converted = await makeHold(variant.id, mine, "converted");
    const alreadyReleased = await makeHold(variant.id, mine, "released");
    const otherSessionHold = await makeHold(variant.id, other);
    const noSession = await makeHold(variant.id, null);

    await releaseHoldsBySession(mine, db);

    expect(await statusOf(activeA.id)).toBe("released");
    expect(await statusOf(activeB.id)).toBe("released");
    expect(await statusOf(converted.id)).toBe("converted");
    expect(await statusOf(alreadyReleased.id)).toBe("released");
    expect(await statusOf(otherSessionHold.id)).toBe("active");
    expect(await statusOf(noSession.id)).toBe("active");
  });

  it("does nothing for a session with no holds", async () => {
    await expect(releaseHoldsBySession(nextSession(), db)).resolves.toBeUndefined();
  });

  it("works inside a transaction and rolls back with it", async () => {
    const variant = await makeVariant(5);
    const session = nextSession();
    const hold = await makeHold(variant.id, session);

    await expect(
      db.transaction(async (tx) => {
        await releaseHoldsBySession(session, tx);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    expect(await statusOf(hold.id)).toBe("active");
  });

  it("is what the oversold branch of order creation uses to free the session's still-active holds", async () => {
    const soldOut = await makeVariant(1);
    const spare = await makeVariant(5);
    const lapsedSession = nextSession();
    const otherSession = nextSession();
    const lapsedHold = await makeHold(soldOut.id, lapsedSession, "released");
    // Another hold of the same session that is still active and cannot be converted any more.
    const stillActive = await makeHold(spare.id, lapsedSession);
    const otherHold = await makeHold(soldOut.id, otherSession);
    const lapsed = fakeCheckoutSession({
      id: lapsedSession,
      holdIds: [lapsedHold.id, stillActive.id],
      lines: [{ variantId: soldOut.id, quantity: 1 }],
    });
    const other = fakeCheckoutSession({
      id: otherSession,
      holdIds: [otherHold.id],
      lines: [{ variantId: soldOut.id, quantity: 1 }],
    });
    const fake = fakeOrdersStripe([lapsed, other], {});
    const deps = {
      db,
      stripe: fake.stripe,
      sendEmail: vi.fn(async (message: unknown) => void message),
      stage: "development" as const,
    };

    expect((await processCheckoutSession(otherSession, deps)).outcome).toBe("created");
    expect((await processCheckoutSession(lapsedSession, deps)).outcome).toBe("oversold");

    expect(await statusOf(stillActive.id)).toBe("released");
  });
});
