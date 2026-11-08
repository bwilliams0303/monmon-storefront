import "server-only";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { orders, packagePresets, type Db, type Order } from "@/lib/db";
import { afterCancelWindow } from "@/lib/orders/cancel";
import { effectivePackage } from "@/lib/orders/package";
import { getOrderView } from "@/lib/orders/view";
import { SHIPPABLE_PAYMENT_STATUSES, canBuyLabel } from "@/lib/orders/status";
import type { SendEmail } from "@/lib/email";
import { orderNumber, orderShippedEmail } from "@/lib/email/templates";
import { ShippoError, ShippoUnknownOutcomeError, type ShippoAddress, type ShippoClient, type ShippoPurchase } from "./shippo";
import { reportError } from "@/lib/monitoring";
import { isTrustedLabelUrl, safeTrackingUrl } from "./links";
import { pickRate } from "./rates";

export type LabelDeps = { db: Db; shippo: ShippoClient; sendEmail: SendEmail };

export type LabelResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

/** A claim older than this is assumed to belong to a request that died. */
const CLAIM_TIMEOUT_MINUTES = 5;

/**
 * Set as the order's attention reason when a purchase may have gone through but Shippo never
 * answered. While the order is flagged with it, no label can be bought: the admin checks Shippo,
 * then clicks "Mark as resolved".
 */
export const LABEL_UNCERTAIN_REASON_PREFIX = "Label purchase uncertain";
const LABEL_UNCERTAIN_REASON = `${LABEL_UNCERTAIN_REASON_PREFIX}: Shippo did not confirm whether a label was bought for this order. Do not buy another label yet. Open your Shippo account, go to Transactions and look for this order number. If a label is there, ask the developer to attach it to this order. If there is none, click "Mark as resolved" below and then Buy label again.`;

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
 * Buys the shipping label for an order, once. Allowed only when the order is
 * `unfulfilled`, payment is `paid` or `partially_refunded`, and the customer's cancel window
 * has passed (see `canBuyLabel`); an order on hold, shipped, canceled, fully refunded, inside
 * the window or being canceled is refused.
 *
 * The package: `packageId` if given, else the package saved on the order, else the
 * default preset. The package used is saved on the order.
 *
 * Safety, in order:
 * 1. An atomic UPDATE "claims" the order (fulfillment `unfulfilled`, payment payable, no live claim,
 *    window over by the DATABASE clock, no cancel claim). A double click or a second admin loses the
 *    claim and buys nothing. The customer's cancel claims with the opposite conditions, so a label
 *    purchase and a cancel can never both win (see lib/orders/cancel.ts).
 * 2. Nothing is saved until Shippo has produced a label. If the rate lookup or the
 *    purchase fails, the claim is released and the order is untouched.
 *    If Shippo never answers the purchase (timeout, dropped connection, 5xx), the outcome is unknown:
 *    the order is flagged `LABEL_UNCERTAIN_REASON_PREFIX` and cannot buy again until an admin has
 *    checked Shippo and resolved the flag. Shippo calls abort well before the Lambda timeout, so
 *    this path always runs.
 * 3. The Shippo transaction id is saved the moment the purchase succeeds, while the
 *    order is still `unfulfilled`. If anything after that fails, a retry finds the id and
 *    only re-reads that transaction from Shippo: it never buys a second label.
 * 4. Only then is the order marked shipped, and the shipped email sent once.
 */
export async function buyLabel(
  orderId: number,
  packageId: number | null,
  deps: LabelDeps,
): Promise<LabelResult> {
  const { db, shippo } = deps;

  const [claimed] = await db
    .update(orders)
    .set({ labelClaimedAt: new Date() })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.fulfillmentStatus, "unfulfilled"),
        inArray(orders.paymentStatus, [...SHIPPABLE_PAYMENT_STATUSES]),
        afterCancelWindow(),
        isNull(orders.cancelClaimedAt),
        sql`not (${orders.needsAttention} and coalesce(${orders.attentionReason}, '') like ${`%${LABEL_UNCERTAIN_REASON_PREFIX}%`})`,
        or(
          isNull(orders.labelClaimedAt),
          lt(orders.labelClaimedAt, sql`now() - make_interval(mins => ${CLAIM_TIMEOUT_MINUTES})`),
        ),
      ),
    )
    .returning();

  if (!claimed) {
    // The database's own clock, so the wording agrees with the claim that just failed.
    const [row] = await db
      .select({ order: orders, dbNow: sql<string>`now()` })
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!row) return fail("That order could not be found.");
    const eligible = canBuyLabel(row.order, new Date(row.dbNow));
    if (!eligible.ok) return fail(eligible.reason);
    if (row.order.needsAttention && row.order.attentionReason?.includes(LABEL_UNCERTAIN_REASON_PREFIX)) {
      return fail(
        "An earlier label purchase for this order did not finish and may have bought a label. Check Shippo first (see the red box on this order), then click Mark as resolved.",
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
    // The package this label was bought with; saved on the order below.
    let usedPresetId: number | null = null;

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
      const presets = await db.select().from(packagePresets);
      const preset =
        packageId !== null
          ? presets.find((p) => p.id === packageId)
          : effectivePackage(claimed, presets);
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
      const rate = pickRate(rates, claimed.shippingService);
      if (!rate) {
        return fail(
          claimed.shippingService === "express"
            ? "This customer paid for express shipping, but Shippo returned no USPS Priority Mail rate for this package and address. No label was bought. Try a different package, or buy the label in Shippo."
            : "Shippo returned no USPS or UPS rates for this package.",
        );
      }

      try {
        purchase = await shippo.buyLabel(rate.id, orderNumber(claimed));
      } catch (error) {
        if (!(error instanceof ShippoUnknownOutcomeError)) throw error;
        await flagUncertain(orderId, db);
        reportError(error, { label: `LABEL PURCHASE UNCERTAIN: order ${orderId}` });
        return fail(
          "Shippo did not confirm the label. It may or may not have been bought. Do not click Buy label again: check your Shippo account for this order number first (see the red box on this order).",
        );
      }
      if (purchase.status === "ERROR") {
        const detail = purchase.messages.slice(0, 2).join(" ");
        return fail(`Shippo could not create the label. ${detail} Nothing was charged.`.trim());
      }
      carrier = rate.provider;
      service = rate.service;
      costCents = rate.amountCents;
      usedPresetId = preset.id;
    }

    // A label link off Shippo's hosts is never saved (it is shown as a link and fetched for printing).
    const labelUrlTrusted = isTrustedLabelUrl(purchase.labelUrl);

    // Persist the transaction id first (the order stays `unfulfilled`), even if the label is still pending.
    try {
      await db
        .update(orders)
        .set({
          shippoTransactionId: purchase.transactionId,
          labelCarrier: carrier,
          labelService: service,
          labelCostCents: costCents,
          trackingNumber: purchase.trackingNumber,
          trackingUrl: safeTrackingUrl(purchase.trackingUrl),
          labelUrl: labelUrlTrusted ? purchase.labelUrl : null,
          ...(usedPresetId !== null ? { packagePresetId: usedPresetId } : {}),
        })
        .where(eq(orders.id, orderId));
    } catch (error) {
      reportError(error, {
        label: `LABEL BOUGHT BUT NOT SAVED: order ${orderId}, Shippo transaction ${purchase.transactionId}`,
      });
      keepClaim = true;
      return fail(
        `A label was bought (Shippo transaction ${purchase.transactionId}) but it could not be saved. Do not click Buy label again; ask the developer to attach it to this order.`,
      );
    }
    if (!labelUrlTrusted) {
      // The transaction id is saved above, so clicking Buy label again cannot buy a second label.
      reportError(new Error("Shippo returned a label link on an unexpected host"), {
        label: `LABEL BOUGHT BUT NOT SAVED: order ${orderId}, Shippo transaction ${purchase.transactionId}`,
      });
      return fail(
        `A label was bought (Shippo transaction ${purchase.transactionId}) but its link was not on a Shippo address, so it was not saved. Do not click Buy label again; ask the developer.`,
      );
    }
    if (purchase.status !== "SUCCESS") return fail(pendingMessage(purchase));

    // A label is bought: finish the shipment even if an admin put the order on hold meanwhile.
    await db
      .update(orders)
      .set({ fulfillmentStatus: "shipped", shippedAt: new Date() })
      .where(
        and(
          eq(orders.id, orderId),
          inArray(orders.fulfillmentStatus, ["unfulfilled", "on_hold"]),
        ),
      );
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
    reportError(error, { label: `Shipped email for order ${orderId} failed` });
    return {
      ok: true,
      message:
        "Label bought and order marked shipped, but the shipped email could not be sent. Use \"Resend shipped email\".",
    };
  }
  return { ok: true, message: "Label bought. The customer has been emailed their tracking link." };
}

/** Appends the uncertain-purchase reason and flags the order. Never throws: the caller is already failing. */
async function flagUncertain(orderId: number, db: Db) {
  await db
    .update(orders)
    .set({
      needsAttention: true,
      attentionReason: sql`case when ${orders.attentionReason} is null or ${orders.attentionReason} = '' then ${LABEL_UNCERTAIN_REASON} else ${orders.attentionReason} || ' ' || ${LABEL_UNCERTAIN_REASON} end`,
    })
    .where(eq(orders.id, orderId))
    .catch((error) => reportError(error, { label: `Could not flag uncertain label purchase: order ${orderId}` }));
}

function pendingMessage(purchase: ShippoPurchase): string {
  return purchase.status === "ERROR"
    ? `Shippo could not create the label. ${purchase.messages.slice(0, 2).join(" ")}`.trim()
    : "The label is still being created by Shippo. Wait a minute and click Buy label again; you will not be charged twice.";
}

function friendly(error: unknown): string {
  if (error instanceof ShippoError) return `${error.message} Nothing was saved.`;
  reportError(error, { label: "Buy label failed" });
  return "Something went wrong while buying the label. If a label was bought, clicking Buy label again will finish the order without buying another.";
}

async function loadShippedEmail(orderId: number, db: Db) {
  const view = await getOrderView(db, orderId);
  if (!view) throw new Error(`Order ${orderId} not found`);
  return orderShippedEmail(view);
}

/** Sends the shipped email unless one already went out. Throws if sending fails (and un-claims). */
export async function sendShippedEmailOnce(orderId: number, deps: Pick<LabelDeps, "db" | "sendEmail">) {
  const { db } = deps;
  const claimed = await db
    .update(orders)
    .set({ shippedEmailSentAt: new Date() })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.fulfillmentStatus, "shipped"),
        isNull(orders.shippedEmailSentAt),
      ),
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
  if (!order || order.fulfillmentStatus !== "shipped") {
    return fail("The shipped email can only be sent for orders that have shipped.");
  }
  try {
    await deps.sendEmail(await loadShippedEmail(orderId, deps.db));
    await deps.db.update(orders).set({ shippedEmailSentAt: new Date() }).where(eq(orders.id, orderId));
  } catch (error) {
    reportError(error, { label: `Resending shipped email for order ${orderId} failed` });
    return fail("The email could not be sent. Try again in a minute.");
  }
  return { ok: true, message: `Shipped email sent to ${order.email}.` };
}
