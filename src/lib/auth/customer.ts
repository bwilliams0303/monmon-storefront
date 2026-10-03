import "server-only";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { customers, orders, type Customer, type Db } from "@/lib/db";
import type { Session } from "./session";

/**
 * Finds or creates the `customers` row for a signed-in user.
 *
 * Keyed by the Cognito `sub`. One exception: when a Google user later adds an
 * email/password login, the account merge (src/auth-triggers) gives them a new
 * `sub`. If the token's email is VERIFIED and an existing row has that email
 * under a different `sub`, the row (and its orders) moves to the new `sub`.
 * Admin emails are never merged, so they are skipped here too.
 */
export async function upsertCustomer(
  db: Db,
  session: Session,
  adminEmails: readonly string[] = [],
): Promise<Customer> {
  const email = session.email.trim();
  const lower = email.toLowerCase();

  const [bySub] = await db
    .select()
    .from(customers)
    .where(eq(customers.cognitoSub, session.sub));

  if (!bySub && session.emailVerified && !adminEmails.includes(lower)) {
    const [previous] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(sql`lower(${customers.email}) = ${lower}`, ne(customers.cognitoSub, session.sub)))
      .orderBy(customers.id)
      .limit(1);
    if (previous) {
      const [moved] = await db
        .update(customers)
        .set({ cognitoSub: session.sub, email, name: session.name })
        .where(eq(customers.id, previous.id))
        .returning();
      return moved;
    }
  }

  const [customer] = await db
    .insert(customers)
    .values({ cognitoSub: session.sub, email, name: session.name })
    .onConflictDoUpdate({
      target: customers.cognitoSub,
      set: { email, name: session.name ?? sql`${customers.name}` },
    })
    .returning();
  return customer;
}

/**
 * Attaches guest orders to the customer, but only when the token's email is
 * verified (`email_verified` true) and matches the order email (case-insensitive).
 * Returns how many orders were attached.
 */
export async function attachGuestOrders(
  db: Db,
  session: Session,
  customerId: number,
): Promise<number> {
  if (!session.emailVerified) return 0;
  const attached = await db
    .update(orders)
    .set({ customerId })
    .where(
      and(
        isNull(orders.customerId),
        sql`lower(${orders.email}) = ${session.email.trim().toLowerCase()}`,
      ),
    )
    .returning({ id: orders.id });
  return attached.length;
}

/** Called on every login: ensure the customer row, then claim matching guest orders. */
export async function syncCustomerOnLogin(
  db: Db,
  session: Session,
  adminEmails: readonly string[] = [],
): Promise<Customer> {
  const customer = await upsertCustomer(db, session, adminEmails);
  await attachGuestOrders(db, session, customer.id);
  return customer;
}
