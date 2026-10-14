import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { customers, discountCodes, orders, type Db } from "@/lib/db";
import { listCustomerStoreCredit } from "./credit";

describe.skipIf(!databaseUrl)("the account's store credit list (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  const sessionPrefix = `cs_test_credit_${run}_`;
  let counter = 0;
  const customerIds: number[] = [];
  const codeIds: number[] = [];

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    if (codeIds.length > 0) await testDb.delete(discountCodes).where(inArray(discountCodes.id, codeIds));
    if (customerIds.length > 0) await testDb.delete(customers).where(inArray(customers.id, customerIds));
    await pool.end();
  });

  async function makeCustomer() {
    const n = ++counter;
    const [customer] = await testDb
      .insert(customers)
      .values({ cognitoSub: `sub-${run}-${n}`, email: `credit-${run}-${n}@example.com` })
      .returning();
    customerIds.push(customer.id);
    return customer;
  }

  async function makeOrder(customerId: number | null, extra: Partial<typeof orders.$inferInsert> = {}) {
    const n = ++counter;
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${n}`,
        customerId,
        email: "x@example.com",
        subtotalCents: 1000,
        totalCents: 1000,
        ...extra,
      })
      .returning();
    return order;
  }

  async function makeCode(sourceOrderId: number | null, amountOffCents: number, extra: Partial<typeof discountCodes.$inferInsert> = {}) {
    const n = ++counter;
    const [code] = await testDb
      .insert(discountCodes)
      .values({
        code: `CRED${run.toUpperCase()}${n}`,
        kind: "store_credit",
        amountOffCents,
        maxRedemptions: 1,
        sourceOrderId,
        ...extra,
      })
      .returning();
    codeIds.push(code.id);
    return code;
  }

  it("lists only the customer's own unused, active store credit", async () => {
    const mine = await makeCustomer();
    const theirs = await makeCustomer();
    const myOrder = await makeOrder(mine.id);
    const myOtherOrder = await makeOrder(mine.id);
    const theirOrder = await makeOrder(theirs.id);
    const guestOrder = await makeOrder(null);

    const older = await makeCode(myOrder.id, 2916);
    const newer = await makeCode(myOtherOrder.id, 700);
    // Not shown: someone else's, a guest order's, no order, spent, switched off, expired, not store credit, not started.
    await makeCode(theirOrder.id, 1111);
    await makeCode(guestOrder.id, 2222);
    await makeCode(null, 3333);
    const spent = await makeCode(myOrder.id, 4444);
    await makeOrder(mine.id, { discountCodeId: spent.id });
    await makeCode(myOrder.id, 5555, { active: false, deactivatedReason: "Order canceled" });
    await makeCode(myOrder.id, 6666, { expiresAt: new Date(Date.now() - 1000) });
    await makeCode(myOrder.id, 7777, { kind: "thank_you" });
    await makeCode(myOrder.id, 8888, { activatesAt: new Date(Date.now() + 3_600_000), active: false });

    const credit = await listCustomerStoreCredit(db, mine.id);

    expect(credit.map((c) => c.code)).toEqual([newer.code, older.code]);
    expect(credit.map((c) => c.amountCents)).toEqual([700, 2916]);
    expect(credit.map((c) => c.orderId)).toEqual([myOtherOrder.id, myOrder.id]);

    expect((await listCustomerStoreCredit(db, theirs.id)).map((c) => c.amountCents)).toEqual([1111]);
    expect(await listCustomerStoreCredit(db, 2_000_000_000)).toEqual([]);
    // sanity: the rows we made are still there
    expect(await testDb.select().from(orders).where(eq(orders.id, guestOrder.id))).toHaveLength(1);
  });
});
