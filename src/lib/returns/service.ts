import "server-only";
import { reportError } from "@/lib/monitoring";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { restockVariants } from "@/lib/catalog/stock";
import { createOneTimeCode, type OneTimeStripe } from "@/lib/discounts/one-time";
import {
  discountCodes,
  orderItems,
  orders,
  returnItems,
  returns,
  type Db,
  type Order,
  type Return,
} from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { refundEmail, storeCreditEmail } from "@/lib/email/returns";
import { orderNumber } from "@/lib/orders/display";
import { ReturnAmountError, computeReturnAmounts, returnBlockedReasons } from "./amounts";
import type { ReturnFormInput } from "./schemas";

/** The slice of Stripe the returns code uses (tests pass a fake). */
export type ReturnsStripe = OneTimeStripe & {
  refunds: Pick<Stripe["refunds"], "create" | "list">;
};

export type ReturnsDeps = { db: Db; stripe: ReturnsStripe; sendEmail: SendEmail };

export type ReturnResult =
  | { ok: true; message: string; returnId: number }
  | { ok: false; error: string; returnId?: number };

/** A claim older than this is assumed to belong to a request that died. */
const CLAIM_TIMEOUT_MINUTES = 2;

const fail = (error: string, returnId?: number): ReturnResult => ({ ok: false, error, returnId });

// ---- Reading ----

export type ReturnRow = Return & {
  items: { orderItemId: number; quantity: number; productName: string; variantLabel: string }[];
  /** The store credit code, when there is one. */
  code: string | null;
};

/** Every return on an order, newest first, with the items and the credit code. */
export async function listReturns(db: Db, orderId: number): Promise<ReturnRow[]> {
  const rows = await db.select().from(returns).where(eq(returns.orderId, orderId)).orderBy(desc(returns.id));
  if (rows.length === 0) return [];
  const items = await db
    .select({
      returnId: returnItems.returnId,
      orderItemId: returnItems.orderItemId,
      quantity: returnItems.quantity,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
    })
    .from(returnItems)
    .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
    .where(
      inArray(
        returnItems.returnId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(returnItems.id));
  const codeIds = rows.flatMap((r) => (r.discountCodeId ? [r.discountCodeId] : []));
  const codes =
    codeIds.length > 0
      ? await db
          .select({ id: discountCodes.id, code: discountCodes.code })
          .from(discountCodes)
          .where(inArray(discountCodes.id, codeIds))
      : [];
  const codeById = new Map(codes.map((c) => [c.id, c.code]));
  return rows.map((row) => ({
    ...row,
    items: items.filter((i) => i.returnId === row.id),
    code: row.discountCodeId ? (codeById.get(row.discountCodeId) ?? null) : null,
  }));
}

/** Money already given back through returns (credit and card), and whether the shipping has been paid back. */
export function summarizeReturns(rows: readonly Pick<Return, "totalCents" | "shippingCents">[]) {
  return {
    paidBackCents: rows.reduce((sum, r) => sum + r.totalCents, 0),
    shippingRefunded: rows.some((r) => r.shippingCents > 0),
  };
}

/** Units already in a return, per order item (pending returns count: they hold their items). */
export async function returnedQuantities(db: Pick<Db, "select">, orderId: number): Promise<Map<number, number>> {
  const rows = await db
    .select({ orderItemId: returnItems.orderItemId, quantity: sql<number>`sum(${returnItems.quantity})::int` })
    .from(returnItems)
    .innerJoin(returns, eq(returns.id, returnItems.returnId))
    .where(eq(returns.orderId, orderId))
    .groupBy(returnItems.orderItemId);
  return new Map(rows.map((r) => [r.orderItemId, r.quantity]));
}

// ---- Recording ----

/**
 * Step 1 of a return: saves it, reserving the items. Inside one transaction that first locks the
 * order row (so two admins, or a double click, take turns): it works out the amount from what is
 * still returnable, then inserts the return and its items. A database trigger on return_items
 * refuses any insert that would return more units than were bought, so over-returning is
 * impossible even if this code were wrong. No money moves here.
 *
 * Sending the same `requestId` again returns the saved return instead of making another.
 */
async function claimReturn(
  db: Db,
  input: ReturnFormInput,
  adminEmail: string,
): Promise<{ ok: true; row: Return } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!order) return { ok: false as const, error: "That order could not be found." };

    const [same] = await tx.select().from(returns).where(eq(returns.requestId, input.requestId));
    if (same) {
      return same.orderId === order.id
        ? { ok: true as const, row: same }
        : { ok: false as const, error: "That request belongs to another order." };
    }

    const blockedReasons = returnBlockedReasons(order);
    if (blockedReasons.includes("not_shipped")) {
      return { ok: false as const, error: "A return can only be recorded after the order has shipped." };
    }
    if (blockedReasons.includes("refunded_in_full")) {
      return { ok: false as const, error: "This order has already been refunded in full." };
    }

    const lines = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id));
    const earlier = await tx.select().from(returns).where(eq(returns.orderId, order.id));
    const returned = await returnedQuantities(tx, order.id);
    const { paidBackCents, shippingRefunded } = summarizeReturns(earlier);

    let amounts;
    try {
      amounts = computeReturnAmounts({
        order,
        lines: lines.map((l) => ({
          id: l.id,
          unitPriceCents: l.unitPriceCents,
          quantity: l.quantity,
          alreadyReturned: returned.get(l.id) ?? 0,
          discountApplies: l.discountApplies,
        })),
        selection: input.items,
        refundShipping: input.refundShipping,
        shippingAlreadyRefunded: shippingRefunded,
        alreadyPaidBackCents: paidBackCents,
      });
    } catch (error) {
      if (error instanceof ReturnAmountError) return { ok: false as const, error: error.message };
      throw error;
    }
    if (amounts.totalCents <= 0) {
      return {
        ok: false as const,
        error: "There is nothing left to give back for these items: they were free, or already paid back.",
      };
    }
    if (input.resolution === "card_refund" && !order.stripePaymentIntentId) {
      return { ok: false as const, error: "This order has no card payment on record, so it cannot be refunded to a card." };
    }

    const [row] = await tx
      .insert(returns)
      .values({
        orderId: order.id,
        requestId: input.requestId,
        adminEmail,
        reason: input.reason,
        resolution: input.resolution,
        itemCents: amounts.itemCents,
        discountCents: amounts.discountCents,
        taxCents: amounts.taxCents,
        shippingCents: amounts.shippingCents,
        totalCents: amounts.totalCents,
        note: input.note,
        restock: input.restock,
      })
      .returning();
    // One statement for all lines. Never empty: the form needs at least one item and the amounts
    // step above refuses an empty selection.
    await tx
      .insert(returnItems)
      .values(input.items.map((item) => ({ returnId: row.id, orderItemId: item.orderItemId, quantity: item.quantity })));
    return { ok: true as const, row };
  });
}

/**
 * Records a return, then does the money step. If the money step fails (Stripe down) the return
 * stays saved as "not finished" and `finishReturn` completes it later; nothing is done twice.
 */
export async function recordReturn(
  input: ReturnFormInput,
  adminEmail: string,
  deps: ReturnsDeps,
): Promise<ReturnResult> {
  const claimed = await claimReturn(deps.db, input, adminEmail);
  if (!claimed.ok) return fail(claimed.error);
  return finishReturn(claimed.row.id, deps);
}

// ---- Finishing ----

function stripeMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? ` Stripe said: ${message}` : "";
}

/** Finds the refund made for this return, if Stripe already made it (an idempotency key only lasts a day). */
async function findRefund(stripe: ReturnsStripe, paymentIntentId: string, refundKey: string): Promise<string | null> {
  const list = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
  return list.data.find((refund) => refund.metadata?.returnKey === refundKey)?.id ?? null;
}

/**
 * Step 2: the money step, the stock, and the email. Safe to run any number of times, also at the
 * same time:
 * - an atomic UPDATE claims the return, so a second request does nothing;
 * - the code or refund id is saved as soon as it exists, and a retry only makes what is missing
 *   (the refund carries a random key stored on the return, and is looked up before it is made);
 * - the stock goes back, and the return is marked done, in one transaction, only after the money step worked.
 * A failure leaves the return saved as not finished, with no stock change.
 */
export async function finishReturn(returnId: number, deps: ReturnsDeps): Promise<ReturnResult> {
  const { db, stripe } = deps;

  const [claimed] = await db
    .update(returns)
    .set({ claimedAt: new Date() })
    .where(
      and(
        eq(returns.id, returnId),
        isNull(returns.completedAt),
        or(
          isNull(returns.claimedAt),
          lt(returns.claimedAt, sql`now() - make_interval(mins => ${CLAIM_TIMEOUT_MINUTES})`),
        ),
      ),
    )
    .returning();

  if (!claimed) {
    const [row] = await db.select().from(returns).where(eq(returns.id, returnId));
    if (!row) return fail("That return could not be found.");
    if (row.completedAt) return { ok: true, message: "This return was already finished.", returnId };
    return fail("This return is being finished right now. Wait a minute, then refresh the page.", returnId);
  }

  // Set when a code or refund was made but could not be saved: the claim then stays until it times out.
  let keepClaim = false;
  try {
    const [order] = await db.select().from(orders).where(eq(orders.id, claimed.orderId));
    if (!order) return fail("That order could not be found.", returnId);

    if (claimed.resolution === "store_credit" && !claimed.discountCodeId) {
      const code = await createOneTimeCode(
        { db, stripe },
        { kind: "store_credit", amountOffCents: claimed.totalCents, sourceOrderId: order.id },
      );
      try {
        await db.update(returns).set({ discountCodeId: code.id }).where(eq(returns.id, returnId));
      } catch (error) {
        reportError(error, {
          label: `STORE CREDIT CODE MADE BUT NOT SAVED: return ${returnId}, discount code id ${code.id}`,
        });
        keepClaim = true;
        return fail(
          `The store credit code ${code.code} was made but could not be saved on this return. Do not try again; ask the developer.`,
          returnId,
        );
      }
    }

    if (claimed.resolution === "card_refund" && !claimed.stripeRefundId) {
      if (!order.stripePaymentIntentId) return fail("This order has no card payment on record.", returnId);
      let refundId = await findRefund(stripe, order.stripePaymentIntentId, claimed.refundKey);
      refundId ??= (
        await stripe.refunds.create(
          {
            payment_intent: order.stripePaymentIntentId,
            amount: claimed.totalCents,
            metadata: { returnKey: claimed.refundKey, orderNumber: orderNumber(order), reason: "return" },
          },
          // The random key on the return, never a database id: local, test and staging databases all share one Stripe sandbox.
          { idempotencyKey: `return-refund-${claimed.refundKey}` },
        )
      ).id;
      try {
        await db.update(returns).set({ stripeRefundId: refundId }).where(eq(returns.id, returnId));
      } catch (error) {
        reportError(error, { label: `REFUND MADE BUT NOT SAVED: return ${returnId}, refund ${refundId}` });
        keepClaim = true;
        return fail(
          `The refund (${refundId}) was sent but could not be saved on this return. Do not try again; ask the developer.`,
          returnId,
        );
      }
    }

    await db.transaction(async (tx) => {
      const [done] = await tx
        .update(returns)
        .set({ completedAt: new Date() })
        .where(and(eq(returns.id, returnId), isNull(returns.completedAt)))
        .returning();
      if (!done?.restock || done.restocked) return;
      const lines = await tx
        .select({ variantId: orderItems.variantId, quantity: returnItems.quantity })
        .from(returnItems)
        .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
        .where(eq(returnItems.returnId, returnId));
      await restockVariants(tx, lines);
      await tx.update(returns).set({ restocked: true }).where(eq(returns.id, returnId));
    });
  } catch (error) {
    return fail(friendly(error), returnId);
  } finally {
    if (!keepClaim) {
      await db
        .update(returns)
        .set({ claimedAt: null })
        .where(eq(returns.id, returnId))
        .catch(() => undefined);
    }
  }

  try {
    await sendReturnEmailOnce(returnId, deps);
  } catch (error) {
    reportError(error, { label: `Email for return ${returnId} failed` });
    return {
      ok: true,
      message: 'The return is saved, but the email to the customer could not be sent. Use "Resend email".',
      returnId,
    };
  }
  return { ok: true, message: "Return saved and the customer has been emailed.", returnId };
}

function friendly(error: unknown): string {
  reportError(error, { label: "Finishing a return failed" });
  const type = (error as { type?: unknown } | null)?.type;
  if (typeof type === "string" && type.startsWith("Stripe")) {
    return `Stripe could not complete this. The return is saved as not finished and nothing was given to the customer yet. You can click "Try again" on it below.${stripeMessage(error)}`;
  }
  return 'Something went wrong. The return is saved as not finished and nothing was given to the customer yet. You can click "Try again" on it below.';
}

// ---- The customer email ----

async function loadEmail(row: Return, order: Order, db: Db) {
  if (row.resolution === "store_credit") {
    if (!row.discountCodeId) throw new Error(`Return ${row.id} has no store credit code`);
    const [code] = await db.select({ code: discountCodes.code }).from(discountCodes).where(eq(discountCodes.id, row.discountCodeId));
    if (!code) throw new Error(`Store credit code ${row.discountCodeId} not found`);
    return storeCreditEmail({ order, amountCents: row.totalCents, code: code.code, source: "return" });
  }
  return refundEmail({ order, amountCents: row.totalCents, includesShipping: row.shippingCents > 0 });
}

/** Sends the customer email for a finished return unless one already went out. Throws if sending fails (and un-claims). */
export async function sendReturnEmailOnce(returnId: number, deps: Pick<ReturnsDeps, "db" | "sendEmail">) {
  const { db } = deps;
  const [claimed] = await db
    .update(returns)
    .set({ emailSentAt: new Date() })
    .where(and(eq(returns.id, returnId), isNull(returns.emailSentAt), isNotNull(returns.completedAt)))
    .returning();
  if (!claimed) return;
  try {
    const [order] = await db.select().from(orders).where(eq(orders.id, claimed.orderId));
    if (!order) throw new Error(`Order ${claimed.orderId} not found`);
    await deps.sendEmail(await loadEmail(claimed, order, db));
  } catch (error) {
    await db.update(returns).set({ emailSentAt: null }).where(eq(returns.id, returnId));
    throw error;
  }
}

/** The "Resend email" button: sends again on purpose, for finished returns only. */
export async function resendReturnEmail(
  returnId: number,
  deps: Pick<ReturnsDeps, "db" | "sendEmail">,
): Promise<ReturnResult> {
  const { db } = deps;
  const [row] = await db.select().from(returns).where(eq(returns.id, returnId));
  if (!row || !row.completedAt) return fail("The email can only be sent for a finished return.", returnId);
  const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId));
  if (!order) return fail("That order could not be found.", returnId);
  try {
    await deps.sendEmail(await loadEmail(row, order, db));
    await db.update(returns).set({ emailSentAt: new Date() }).where(eq(returns.id, returnId));
  } catch (error) {
    reportError(error, { label: `Resending the email for return ${returnId} failed` });
    return fail("The email could not be sent. Try again in a minute.", returnId);
  }
  return { ok: true, message: `Email sent to ${order.email}.`, returnId };
}
