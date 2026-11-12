import "server-only";
import { and, eq } from "drizzle-orm";
import { createOneTimeCode, type OneTimeStripe } from "@/lib/discounts/one-time";
import { discountCodes, welcomeOfferClaims, type Customer, type Db } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { welcomeOfferEmail } from "@/lib/email/welcome";
import { reportError } from "@/lib/monitoring";
import { STORE_CONFIG } from "@/lib/store-config";
import { hashWelcomeEmail } from "./normalize";

export type WelcomeDeps = {
  db: Db;
  stripe: OneTimeStripe;
  sendEmail: SendEmail;
  /** HMAC key for the stored email hash (PASSWORD_RESET_SECRET, the shared server HMAC key; see src/lib/env.ts). */
  secret: string;
  adminEmails: readonly string[];
};

export type WelcomeResult = "issued" | "skipped" | "failed";

/**
 * Gives a new account its ONE welcome code, by email. Called after sign-in; never throws, so it can
 * never break signing in.
 *
 * Who is eligible: only a customer row created by this very sign-in (`isNewCustomer`), so accounts
 * that existed before the feature never get a code merely by signing in again, and the Google-then-email
 * merge (which re-keys an old row) does not count. Admins (ADMIN_EMAILS) are skipped.
 *
 * One per email address, ever: the claim is a row keyed by an HMAC of the normalised address. It is
 * made with insert-on-conflict-do-nothing and is never deleted, so deleting the account and signing up
 * again with the same address finds the claim and gets nothing. A claim whose code is still null (Stripe
 * or the email failed last time) is finished by the next sign-in, whether or not that customer row is
 * new. The claim row is locked while the code is made and mailed, so two sign-ins at once make one code.
 */
export async function ensureWelcomeOffer(
  deps: WelcomeDeps,
  customer: Pick<Customer, "id" | "email">,
  { isNewCustomer }: { isNewCustomer: boolean },
): Promise<WelcomeResult> {
  try {
    const { db } = deps;
    if (deps.adminEmails.includes(customer.email.trim().toLowerCase())) return "skipped";
    const emailHash = hashWelcomeEmail(customer.email, deps.secret);

    if (isNewCustomer) {
      await db.insert(welcomeOfferClaims).values({ emailHash }).onConflictDoNothing();
    }
    const [claim] = await db.select().from(welcomeOfferClaims).where(eq(welcomeOfferClaims.emailHash, emailHash));
    if (!claim || claim.discountCodeId !== null) return "skipped";

    return await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(welcomeOfferClaims)
        .where(eq(welcomeOfferClaims.id, claim.id))
        .for("update");
      if (!locked || locked.discountCodeId !== null) return "skipped"; // another sign-in finished it first

      let issued;
      try {
        issued = await createOneTimeCode(
          { db, stripe: deps.stripe },
          { kind: "welcome", percentOff: STORE_CONFIG.welcomeOfferPercentOff, issuedToCustomerId: customer.id },
        );
      } catch (error) {
        // Nothing was kept (createOneTimeCode cleans up); the claim stays unfinished for the next sign-in.
        reportError(error, { label: `Could not create the welcome code for customer ${customer.id}` });
        return "failed";
      }
      try {
        await deps.sendEmail(
          welcomeOfferEmail({ to: customer.email.trim(), code: issued.code, percentOff: STORE_CONFIG.welcomeOfferPercentOff }),
        );
      } catch (error) {
        reportError(error, { label: `Could not email the welcome code to customer ${customer.id}` });
        await switchOff(deps, issued.id, "Welcome email failed");
        return "failed";
      }
      await tx
        .update(welcomeOfferClaims)
        .set({ discountCodeId: issued.id })
        .where(eq(welcomeOfferClaims.id, claim.id));
      return "issued";
    });
  } catch (error) {
    reportError(error, { label: `Could not check the welcome offer for customer ${customer.id}` });
    return "failed";
  }
}

/** A code that was made but never delivered: switch it off so the retry's new code is the only live one. */
async function switchOff(deps: WelcomeDeps, codeId: number, reason: string): Promise<void> {
  try {
    const [row] = await deps.db
      .update(discountCodes)
      .set({ active: false, deactivatedReason: reason })
      .where(and(eq(discountCodes.id, codeId), eq(discountCodes.kind, "welcome")))
      .returning({ promotionCodeId: discountCodes.stripePromotionCodeId });
    if (row?.promotionCodeId) await deps.stripe.promotionCodes.update(row.promotionCodeId, { active: false });
  } catch (error) {
    reportError(error, { label: `Could not switch off undelivered welcome code ${codeId}` });
  }
}
