import "server-only";
import { after } from "next/server";
import { getDb, type Customer } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { reportError } from "@/lib/monitoring";
import { getStripe } from "@/lib/stripe";
import { ensureWelcomeOffer, type WelcomeDeps } from "./offer";

/**
 * Starts the welcome offer for a customer after the response is sent. Skips admins. At sign-in it is
 * called for every login (an unfinished claim is retried); elsewhere only for a row the request just inserted. Never throws: a failure here
 * must not break the page, sign-in or checkout that triggered it. The claim table de-duplicates, so
 * calling it twice for the same address is harmless.
 */
export function scheduleWelcomeOffer(
  customer: Pick<Customer, "id" | "email">,
  { isNewCustomer }: { isNewCustomer: boolean },
  adminEmails: readonly string[],
  schedule: (work: () => unknown) => void = after,
  makeDeps: () => WelcomeDeps = () => ({
    db: getDb(),
    stripe: getStripe(),
    sendEmail,
    secret: env().PASSWORD_RESET_SECRET,
    adminEmails,
  }),
): void {
  if (adminEmails.includes(customer.email.trim().toLowerCase())) return;
  try {
    schedule(() => ensureWelcomeOffer(makeDeps(), customer, { isNewCustomer }));
  } catch (error) {
    reportError(error, { label: `Could not schedule the welcome offer for customer ${customer.id}` });
  }
}
