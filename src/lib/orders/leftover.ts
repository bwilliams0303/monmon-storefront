import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { createOneTimeCode, type OneTimeStripe } from "@/lib/discounts/one-time";
import { creditLeftovers, discountCodes, orders, type Db } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { storeCreditEmail } from "@/lib/email/returns";
import { formatPrice } from "@/lib/catalog/format";
import { reportError } from "@/lib/monitoring";

export type LeftoverDeps = { db: Db; stripe: OneTimeStripe; sendEmail: SendEmail };

/**
 * A store-credit code is worth a fixed amount, but Stripe takes off at most the order's items. When an
 * order used such a code and Stripe applied less than the code is worth, the rest would be lost, so
 * this issues a NEW store-credit code for the difference and emails it.
 *
 * Safe to call any number of times, also at the same time (the webhook can arrive twice): a row in
 * credit_leftovers is claimed first (one per order), the code is made once under that claim, and the
 * email is claimed with its own atomic UPDATE. A repeat only finishes what a failed attempt left.
 *
 * This NEVER throws: the customer has already paid, so a problem here must not stop the order. It is
 * logged, and the order is flagged for an admin so the customer is not left short.
 */
export async function issueLeftoverCredit(deps: LeftoverDeps, orderId: number): Promise<void> {
  try {
    await issue(deps, orderId);
  } catch (error) {
    reportError(error, { label: `Could not issue the leftover store credit for order ${orderId}` });
    try {
      await deps.db
        .update(orders)
        .set({
          needsAttention: true,
          attentionReason:
            "The customer used a store credit code worth more than the order, and the leftover credit could not be fully issued or emailed. Look for a store credit code from this order on the Discount codes page and send it to them, or make a new one for the difference.",
        })
        .where(and(eq(orders.id, orderId), isNull(orders.attentionReason)));
    } catch (flagError) {
      reportError(flagError, { label: `Could not flag order ${orderId} for its leftover store credit` });
    }
  }
}

async function issue({ db, stripe, sendEmail }: LeftoverDeps, orderId: number): Promise<void> {
  const [used] = await db
    .select({
      appliedCents: orders.discountCents,
      codeAmountCents: discountCodes.amountOffCents,
      kind: discountCodes.kind,
    })
    .from(orders)
    .innerJoin(discountCodes, eq(discountCodes.id, orders.discountCodeId))
    .where(eq(orders.id, orderId));
  if (!used || used.kind !== "store_credit" || used.codeAmountCents === null) return;
  const leftoverCents = used.codeAmountCents - used.appliedCents;
  if (leftoverCents <= 0) return;

  const [claimed] = await db.insert(creditLeftovers).values({ orderId }).onConflictDoNothing().returning();
  let row = claimed;
  if (claimed) {
    try {
      const code = await createOneTimeCode(
        { db, stripe },
        { kind: "store_credit", amountOffCents: leftoverCents, sourceOrderId: orderId },
      );
      [row] = await db
        .update(creditLeftovers)
        .set({ discountCodeId: code.id })
        .where(eq(creditLeftovers.orderId, orderId))
        .returning();
    } catch (error) {
      // Nothing was kept (createOneTimeCode cleans up after itself), so give the claim back for the next try.
      await db
        .delete(creditLeftovers)
        .where(and(eq(creditLeftovers.orderId, orderId), isNull(creditLeftovers.discountCodeId)))
        .catch(() => undefined);
      throw error;
    }
  } else {
    [row] = await db.select().from(creditLeftovers).where(eq(creditLeftovers.orderId, orderId));
  }

  // No code yet means another request is making it right now. Done means the customer was told.
  if (!row?.discountCodeId || row.emailedAt) return;

  const [emailClaim] = await db
    .update(creditLeftovers)
    .set({ emailedAt: new Date() })
    .where(and(eq(creditLeftovers.orderId, orderId), isNull(creditLeftovers.emailedAt)))
    .returning();
  if (!emailClaim) return;
  try {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    const [code] = await db.select({ code: discountCodes.code }).from(discountCodes).where(eq(discountCodes.id, row.discountCodeId));
    if (!order || !code) throw new Error(`Order ${orderId} or its leftover code is missing (${formatPrice(leftoverCents)})`);
    await sendEmail(storeCreditEmail({ order, amountCents: leftoverCents, code: code.code, source: "leftover" }));
  } catch (error) {
    await db.update(creditLeftovers).set({ emailedAt: null }).where(eq(creditLeftovers.orderId, orderId));
    throw error;
  }
}
