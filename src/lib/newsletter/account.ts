import "server-only";
import { after } from "next/server";
import { getDb, type Customer, type Db } from "@/lib/db";
import { reportError } from "@/lib/monitoring";
import { subscribe } from "./service";

/**
 * Creating an account also subscribes the address to the newsletter in Klaviyo (disclosed on the sign-in page,
 * Terms and Privacy). Call it only for a row the request just inserted; admins are skipped. Runs after
 * the response is sent and never throws: a failure must not break sign-in. Subscribing twice is harmless
 * (Klaviyo ignores a repeat address). Joining the list never creates an account, only the reverse.
 */
export function subscribeNewAccount(
  customer: Pick<Customer, "id" | "email">,
  { isNewCustomer }: { isNewCustomer: boolean },
  adminEmails: readonly string[],
  schedule: (work: () => unknown) => void = after,
  getDatabase: () => Db = getDb,
): void {
  if (!isNewCustomer) return;
  const email = customer.email.trim().toLowerCase();
  if (adminEmails.includes(email)) return;
  try {
    schedule(async () => {
      try {
        await subscribe(getDatabase(), email, "Account sign-up");
      } catch (error) {
        // The label carries the id only, never the address.
        reportError(error, { label: `Could not subscribe new customer ${customer.id} to the newsletter` });
      }
    });
  } catch (error) {
    reportError(error, { label: `Could not schedule the newsletter sign-up for customer ${customer.id}` });
  }
}
