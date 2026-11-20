import "server-only";
import { authConfig } from "@/lib/auth/config";
import { upsertRequestCustomer } from "@/lib/auth/request-customer";
import { getSession } from "@/lib/auth/dal";
import type { Db } from "@/lib/db";

/**
 * The signed-in shopper's customer id (their customers row is made on demand, as checkout does),
 * or null for a guest. Discount codes are checked against this, never against anything the browser sends.
 */
export async function currentCustomerId(db: Db): Promise<number | null> {
  const session = await getSession();
  if (!session) return null;
  const customer = await upsertRequestCustomer(db, session, authConfig().adminEmails);
  return customer.id;
}
