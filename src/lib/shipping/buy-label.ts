import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { orderItems, orders, packagePresets, type Db, type Order } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { orderNumber, orderShippedEmail } from "@/lib/email/templates";
import { ShippoError, type ShippoAddress, type ShippoClient, type ShippoPurchase } from "./shippo";
import { pickRate } from "./rates";

export type LabelDeps = { db: Db; shippo: ShippoClient; sendEmail: SendEmail };

export type LabelResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

/** A claim older than this is assumed to belong to a request that died. */
const CLAIM_TIMEOUT_MINUTES = 5;

const fail = (error: string): LabelResult => ({ ok: false, error });

function shippoAddress(order: Order): ShippoAddress | null {
  const a = order.shippingAddress;
  if (!a?.name || !a.line1 || !a.city || !a.state || !a.postalCode || !a.country) return null;
  return {
    name: a.name,
    street1: a.line1,
    ...(a.line2 ? { street2: a.line2 } : {}),
    city: a.city,
    state: a.state,
    zip: a.postalCode,
    country: a.country,
    ...(a.phone ? { phone: a.phone } : {}),
    email: order.email,
  };
}

/**
 * Buys the shipping label for a paid order, once.
 *
 * Safety, in order:
 * 1. An atomic UPDATE "claims" the order (status must be `paid`, no live claim).
 *    A double click or a second admin loses the claim and buys nothing.
 * 2. Nothing is saved until Shippo has produced a label. If the rate lookup or the
 *    purchase fails, the claim is released and the order is untouched.
 * 3. The Shippo transaction id is saved the moment the purchase succeeds, while the
 *    order is still `paid`. If anything after that fails, a retry finds the id and
 *    only re-reads that transaction from Shippo: it never buys a second label.
 * 4. Only then is the order marked shipped, and the shipped email sent once.
 */
export async function buyLabel(
  orderId: number,
  packageId: number,
  deps: LabelDeps,
): Promise<LabelResult> {
  const { db, shippo } = deps;

  const [claimed] = await db
    .update(orders)
    .set({ labelClaimedAt: new Date() })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.status, "paid"),
        or(
          isNull(orders.labelClaimedAt),
          lt(orders.labelClaimedAt, sql`now() - make_interval(mins => ${CLAIM_TIMEOUT_MINUTES})`),
        ),
      ),
    )
    .returning();

  if (!claimed) {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    if (!order) return fail("That order could not be found.");
    if (order.status !== "paid") {
      return fail(
        order.status === "shipped"
          ? "This order has already shipped. No second label was bought."
          : "Labels can only be bought for paid orders. This order is refunded or canceled.",
      );
    }
    return fail(
      "A label for this order is already being bought. Wait a minute, then refresh the page.",
    );
  }

  // Set when a label was bought but could not be saved: the claim then stays until it times out.
  let keepClaim = false;
  try {
    let purchase: ShippoPurchase;
    let carrier: string;
    let service: string;
    let costCents: number;

    if (claimed.shippoTransactionId) {
      // An earlier attempt already bought the label: finish it, never buy again.
      purchase = await shippo.getTransaction(claimed.shippoTransactionId);
      if (purchase.status !== "SUCCESS") return fail(pendingMessage(purchase));
      const rate = purchase.rateId ? await shippo.getRate(purchase.rateId) : null;
      carrier = rate?.provider ?? claimed.labelCarrier ?? "";
      service = rate?.service ?? claimed.labelService ?? "";
      costCents = rate?.amountCents ?? claimed.labelCostCents ?? 0;
    } else {
      const address = shippoAddress(claimed);
      if (!address) {
        return fail("The shipping address on this order is incomplete, so a label cannot be bought.");
      }
      const [preset] = await db.select().from(packagePresets).where(eq(packagePresets.id, packageId));
      if (!preset) return fail("Pick a package size first (see the Packages page).");

      const rates = await shippo.getRates({
        to: address,
        parcel: {
          length: preset.lengthIn,
          width: preset.widthIn,
          height: preset.heightIn,
          weightOz: preset.weightOz,
        },
      });
      const rate = pickRate(rates);
      if (!rate) return fail("Shippo returned no usable shipping rates for this package.");

      purchase = await shippo.buyLabel(rate.id, orderNumber(claimed));
      if (purchase.status === "ERROR") {
        const detail = purchase.messages.slice(0, 2).join(" ");
        return fail(`Shippo could not create the label. ${detail} Nothing was charged.`.trim());
      }
      carrier = rate.provider;
      service = rate.service;
      costCents = rate.amountCents;
    }

    // Persist the transaction id first (status stays `paid`), even if the label is still pending.
    try {
      await db
        .update(orders)
        .set({
          shippoTransactionId: purchase.transactionId,
          labelCarrier: carrier,
          labelService: service,
          labelCostCents: costCents,
          trackingNumber: purchase.trackingNumber,
          trackingUrl: purchase.trackingUrl,
          labelUrl: purchase.labelUrl,
        })
        .where(eq(orders.id, orderId));
    } catch (error) {
      console.error(
        `LABEL BOUGHT BUT NOT SAVED: order ${orderId}, Shippo transaction ${purchase.transactionId}`,
        error,
      );
      keepClaim = true;
      return fail(
        `A label was bought (Shippo transaction ${purchase.transactionId}) but it could not be saved. Do not click Buy label again; ask the developer to attach it to this order.`,
      );
    }
    if (purchase.status !== "SUCCESS") return fail(pendingMessage(purchase));

    await db
      .update(orders)
      .set({ status: "shipped", shippedAt: new Date() })
      .where(and(eq(orders.id, orderId), eq(orders.status, "paid")));
  } catch (error) {
    return fail(friendly(error));
  } finally {
    // Free the claim so a retry can run (a shipped order is blocked by its status anyway).
    if (!keepClaim) {
      await db
        .update(orders)
        .set({ labelClaimedAt: null })
        .where(eq(orders.id, orderId))
        .catch(() => undefined);
    }
  }

  try {
    await sendShippedEmailOnce(orderId, deps);
  } catch (error) {
    console.error(`Shipped email for order ${orderId} failed`, error);
    return {
      ok: true,
      message:
        "Label bought and order marked shipped, but the shipped email could not be sent. Use \"Resend shipped email\".",
    };
  }
  return { ok: true, message: "Label bought. The customer has been emailed their tracking link." };
}

function pendingMessage(purchase: ShippoPurchase): string {
  return purchase.status === "ERROR"
    ? `Shippo could not create the label. ${purchase.messages.slice(0, 2).join(" ")}`.trim()
    : "The label is still being created by Shippo. Wait a minute and click Buy label again; you will not be charged twice.";
}

function friendly(error: unknown): string {
  if (error instanceof ShippoError) return `${error.message} Nothing was saved.`;
  console.error("Buy label failed", error);
  return "Something went wrong while buying the label. If a label was bought, clicking Buy label again will finish the order without buying another.";
}

async function loadShippedEmail(orderId: number, db: Db) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw new Error(`Order ${orderId} not found`);
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  return orderShippedEmail({ order, items });
}

/** Sends the shipped email unless one already went out. Throws if sending fails (and un-claims). */
export async function sendShippedEmailOnce(orderId: number, deps: Pick<LabelDeps, "db" | "sendEmail">) {
  const { db } = deps;
  const claimed = await db
    .update(orders)
    .set({ shippedEmailSentAt: new Date() })
    .where(
      and(eq(orders.id, orderId), eq(orders.status, "shipped"), isNull(orders.shippedEmailSentAt)),
    )
    .returning({ id: orders.id });
  if (claimed.length === 0) return;

  try {
    await deps.sendEmail(await loadShippedEmail(orderId, db));
  } catch (error) {
    await db.update(orders).set({ shippedEmailSentAt: null }).where(eq(orders.id, orderId));
    throw error;
  }
}

/** The "Resend shipped email" button: sends again on purpose, for shipped orders only. */
export async function resendShippedEmail(
  orderId: number,
  deps: Pick<LabelDeps, "db" | "sendEmail">,
): Promise<LabelResult> {
  const [order] = await deps.db.select().from(orders).where(eq(orders.id, orderId));
  if (!order || order.status !== "shipped") {
    return fail("The shipped email can only be sent for orders that have shipped.");
  }
  try {
    await deps.sendEmail(await loadShippedEmail(orderId, deps.db));
    await deps.db.update(orders).set({ shippedEmailSentAt: new Date() }).where(eq(orders.id, orderId));
  } catch (error) {
    console.error(`Resending shipped email for order ${orderId} failed`, error);
    return fail("The email could not be sent. Try again in a minute.");
  }
  return { ok: true, message: `Shipped email sent to ${order.email}.` };
}
