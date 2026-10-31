import { afterAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { customers, orderItems, orders, type Db } from "@/lib/db";
import { attachGuestOrders, syncCustomerOnLogin, upsertCustomer } from "./customer";
import { getCustomerOrder, listCustomerOrders } from "./orders";
import type { Session } from "./session";

// Commits real rows (the functions take a Db, not a transaction), so everything is
// tagged and deleted again in afterAll.
describe.skipIf(!databaseUrl)("customers, guest-order attach and order ownership (integration)", () => {
  const { pool, db: testDb } = createTestDb();
  const db = testDb as unknown as Db;
  const run = tag();
  let counter = 0;
  const next = () => ++counter;

  afterAll(async () => {
    await testDb.delete(orders).where(like(orders.stripeCheckoutSessionId, `cs_test_auth_${run}_%`));
    await testDb.delete(customers).where(like(customers.cognitoSub, `auth-${run}-%`));
    await pool.end();
  });

  const email = (label: string) => `${label}-${run}@example.test`;
  const sub = () => `auth-${run}-${next()}`;

  function session(overrides: Partial<Session> = {}): Session {
    return {
      sub: sub(),
      email: email("pat"),
      emailVerified: true,
      name: "Pat",
      groups: [],
      identityProvider: "Cognito",
      ...overrides,
    };
  }

  async function makeOrder(orderEmail: string, customerId: number | null = null) {
    const [order] = await testDb
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `cs_test_auth_${run}_${next()}`,
        email: orderEmail,
        customerId,
        subtotalCents: 2500,
        totalCents: 2500,
      })
      .returning();
    return order;
  }

  const customerIdOf = async (orderId: number) =>
    (await testDb.select().from(orders).where(eq(orders.id, orderId)))[0].customerId;

  describe("upsertCustomer", () => {
    it("creates a row once per sub and updates the email on later sign-ins", async () => {
      const s = session();
      const first = await upsertCustomer(db, s);
      const again = await upsertCustomer(db, { ...s, email: email("renamed") });
      expect(again.id).toBe(first.id);
      expect(again.email).toBe(email("renamed"));
      expect(first.cognitoSub).toBe(s.sub);
    });

    it("moves the row to the new sub when a verified email re-appears under a merged account", async () => {
      const email1 = email("merge");
      const googleSub = sub();
      const original = await upsertCustomer(db, session({ sub: googleSub, email: email1 }));
      const order = await makeOrder(email1, original.id);

      const mergedSub = sub();
      const merged = await upsertCustomer(db, session({ sub: mergedSub, email: email1 }));
      expect(merged.id).toBe(original.id);
      expect(merged.cognitoSub).toBe(mergedSub);
      expect(await customerIdOf(order.id)).toBe(original.id);
    });

    it("does not take over a row when the new sign-in's email is not verified", async () => {
      const email1 = email("unverified");
      const original = await upsertCustomer(db, session({ email: email1 }));
      const other = await upsertCustomer(db, session({ email: email1, emailVerified: false }));
      expect(other.id).not.toBe(original.id);
      const [still] = await testDb.select().from(customers).where(eq(customers.id, original.id));
      expect(still.cognitoSub).toBe(original.cognitoSub);
    });

    it("never moves rows for admin emails", async () => {
      const adminEmail = email("admin");
      const original = await upsertCustomer(db, session({ email: adminEmail }), [adminEmail]);
      const other = await upsertCustomer(db, session({ email: adminEmail }), [adminEmail]);
      expect(other.id).not.toBe(original.id);
    });
  });

  describe("syncCustomerOnLogin: created", () => {
    it("is true only for the login that makes the row, not for a repeat login or a merge", async () => {
      const mine = email("created");
      const s = session({ email: mine });
      expect((await syncCustomerOnLogin(db, s)).created).toBe(true);
      expect((await syncCustomerOnLogin(db, s)).created).toBe(false);
      const merged = await syncCustomerOnLogin(db, session({ email: mine }));
      expect(merged.created).toBe(false);
    });
  });

  describe("guest order attach", () => {
    it("attaches guest orders only when the token email is verified and matches (case-insensitive)", async () => {
      const mine = email("attach");
      const guestOrder = await makeOrder(mine.toUpperCase());
      const someoneElses = await makeOrder(email("other"));

      const { customer } = await syncCustomerOnLogin(db, session({ email: mine }));
      expect(await customerIdOf(guestOrder.id)).toBe(customer.id);
      expect(await customerIdOf(someoneElses.id)).toBeNull();
    });

    it("does NOT attach when the email is unverified, even if it matches", async () => {
      const mine = email("noattach");
      const guestOrder = await makeOrder(mine);
      const s = session({ email: mine, emailVerified: false });
      const customer = await upsertCustomer(db, s);
      expect(await attachGuestOrders(db, s, customer.id)).toBe(0);
      expect(await customerIdOf(guestOrder.id)).toBeNull();

      await syncCustomerOnLogin(db, s);
      expect(await customerIdOf(guestOrder.id)).toBeNull();
    });

    it("never reassigns an order that already belongs to a customer", async () => {
      const mine = email("owned");
      const owner = await upsertCustomer(db, session({ email: email("owner") }));
      const owned = await makeOrder(mine, owner.id);

      await syncCustomerOnLogin(db, session({ email: mine }));
      expect(await customerIdOf(owned.id)).toBe(owner.id);
    });
  });

  describe("order history ownership", () => {
    it("lists only the customer's own orders, newest first", async () => {
      const a = await upsertCustomer(db, session({ email: email("list-a") }));
      const b = await upsertCustomer(db, session({ email: email("list-b") }));
      const first = await makeOrder(email("list-a"), a.id);
      const second = await makeOrder(email("list-a"), a.id);
      await makeOrder(email("list-b"), b.id);

      const list = await listCustomerOrders(db, a.id);
      expect(list.map((o) => o.id)).toEqual([second.id, first.id]);
    });

    it("returns the order with items for its owner", async () => {
      const owner = await upsertCustomer(db, session({ email: email("detail") }));
      const order = await makeOrder(email("detail"), owner.id);
      await testDb.insert(orderItems).values({
        orderId: order.id,
        productName: "Tee",
        variantLabel: "Black / M",
        sku: "T-1",
        unitPriceCents: 2500,
        quantity: 1,
      });

      const found = await getCustomerOrder(db, owner.id, String(order.id));
      expect(found?.order.id).toBe(order.id);
      expect(found?.items).toHaveLength(1);
    });

    it("answers 'not found' (null) for another customer's order, a guest order, and bad ids", async () => {
      const owner = await upsertCustomer(db, session({ email: email("own") }));
      const intruder = await upsertCustomer(db, session({ email: email("intruder") }));
      const theirs = await makeOrder(email("own"), owner.id);
      const guest = await makeOrder(email("guest"));

      expect(await getCustomerOrder(db, intruder.id, String(theirs.id))).toBeNull();
      expect(await getCustomerOrder(db, intruder.id, String(guest.id))).toBeNull();
      for (const bad of ["abc", "-1", "0", "1e2", "1 OR 1=1", "99999999999", "", undefined]) {
        expect(await getCustomerOrder(db, owner.id, bad), String(bad)).toBeNull();
      }
      expect(await getCustomerOrder(db, owner.id, "2147483647")).toBeNull();
    });
  });
});
