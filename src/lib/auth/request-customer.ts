import "server-only";
import { upsertCustomerTracked } from "./customer";
import { subscribeNewAccount } from "@/lib/newsletter/account";
import { scheduleWelcomeOffer } from "@/lib/welcome/schedule";
import type { Customer, Db } from "@/lib/db";
import type { Session } from "./session";

/**
 * upsertCustomer for code that runs inside a request (pages, server actions, requireCustomer).
 * When this call is the one that creates the row (the login callback's sync failed earlier), the
 * welcome offer is started and the address joins the newsletter list. Use plain upsertCustomer only outside a request.
 */
export async function upsertRequestCustomer(
  db: Db,
  session: Session,
  adminEmails: readonly string[] = [],
): Promise<Customer> {
  const { customer, created } = await upsertCustomerTracked(db, session, adminEmails);
  // Only a row this call inserted starts the offer; the login callback already covers every sign-in.
  if (created) {
    scheduleWelcomeOffer(customer, { isNewCustomer: true }, adminEmails);
    subscribeNewAccount(customer, { isNewCustomer: true }, adminEmails);
  }
  return customer;
}
