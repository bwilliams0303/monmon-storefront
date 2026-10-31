import "server-only";
import { after } from "next/server";
import { getDb, type Customer, type Db } from "@/lib/db";
import { reportError } from "@/lib/monitoring";
import { addSignup } from "./service";

/**
 * Creating an account also puts the address on the newsletter list (disclosed on the sign-in page,
 * Terms and Privacy). Call it only for a row the request just inserted; admins are skipped. Runs after
 * the response is sent and never throws: a failure must not break sign-in. Adding twice is harmless
 * (the list ignores a repeat address). Joining the list never creates an account, only the reverse.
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
        await addSignup(getDatabase(), { email, source: "account" });
      } catch (error) {
        // The label carries the id only, never the address.
        reportError(error, { label: `Could not add new customer ${customer.id} to the newsletter list` });
      }
    });
  } catch (error) {
    reportError(error, { label: `Could not schedule the newsletter sign-up for customer ${customer.id}` });
  }
}
