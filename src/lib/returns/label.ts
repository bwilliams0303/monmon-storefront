import "server-only";
import { and, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { orders, packagePresets, returnLabels, type Db, type Order, type ReturnLabel } from "@/lib/db";
import type { SendEmail } from "@/lib/email";
import { returnLabelEmail } from "@/lib/email/returns";
import { effectivePackage } from "@/lib/orders/package";
import { reportError } from "@/lib/monitoring";
import { isTrustedLabelUrl, safeTrackingUrl } from "@/lib/shipping/links";
import { pickRate } from "@/lib/shipping/rates";
import { ShippoError, type ShippoAddress, type ShippoClient } from "@/lib/shipping/shippo";

export type ReturnLabelDeps = { db: Db; shippo: ShippoClient; sendEmail: SendEmail };

export type ReturnLabelResult = { ok: true; message: string } | { ok: false; error: string };

/** A claim older than this is assumed to belong to a request that died. */
const CLAIM_TIMEOUT_MINUTES = 5;

const fail = (error: string): ReturnLabelResult => ({ ok: false, error });

function customerAddress(order: Order): ShippoAddress | null {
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

export function listReturnLabels(db: Db, orderId: number): Promise<ReturnLabel[]> {
  return db.select().from(returnLabels).where(eq(returnLabels.orderId, orderId)).orderBy(desc(returnLabels.id));
}

/**
 * Buys a prepaid Shippo RETURN label (customer's address back to ours, in the order's package) and
 * emails it to the customer. For any return the owner has approved, whatever the reason: the shop
 * always pays and the customer pays nothing. Pressing the button is the approval.
 *
 * Shippo makes return labels scan-based: they cost nothing until the carrier scans them, so a label
 * that is never used is never charged. Shippo wants the shipment described like the outbound one
 * (from us, to the customer) with `extra.is_return`, and swaps the addresses itself.
 *
 * Safe against double clicks: the label row is saved first under a random `requestId` made when the
 * button was shown (same id again lands on the same row), an atomic UPDATE claims the buying step,
 * and the Shippo transaction id is saved the moment the purchase succeeds, so a retry only
 * finishes the email and never buys a second label. Pressing the button again on a fresh page
 * (a new requestId) buys another label on purpose.
 */
export async function emailReturnLabel(
  input: { orderId: number; requestId: string },
  adminEmail: string,
  deps: ReturnLabelDeps,
): Promise<ReturnLabelResult> {
  const { db } = deps;

  const claimed = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!order) return { error: "That order could not be found." };
    const [same] = await tx.select().from(returnLabels).where(eq(returnLabels.requestId, input.requestId));
    if (same) return same.orderId === order.id ? { row: same } : { error: "That request belongs to another order." };
    if (order.fulfillmentStatus !== "shipped") return { error: "A return label can be sent once the order has shipped." };
    if (!customerAddress(order)) {
      return { error: "The shipping address on this order is incomplete, so a label cannot be bought." };
    }
    const [row] = await tx
      .insert(returnLabels)
      .values({ orderId: order.id, requestId: input.requestId, adminEmail })
      .returning();
    return { row };
  });
  if (!claimed.row) return fail(claimed.error ?? "Something went wrong.");
  return finishReturnLabel(claimed.row.id, deps);
}

/** Buys the label if it is not bought yet, then emails it once. Safe to run again, also at the same time. */
export async function finishReturnLabel(labelId: number, deps: ReturnLabelDeps): Promise<ReturnLabelResult> {
  const { db, shippo } = deps;

  const [claimed] = await db
    .update(returnLabels)
    .set({ claimedAt: new Date() })
    .where(
      and(
        eq(returnLabels.id, labelId),
        or(
          isNull(returnLabels.claimedAt),
          lt(returnLabels.claimedAt, sql`now() - make_interval(mins => ${CLAIM_TIMEOUT_MINUTES})`),
        ),
      ),
    )
    .returning();
  if (!claimed) {
    const [row] = await db.select().from(returnLabels).where(eq(returnLabels.id, labelId));
    if (!row) return fail("That return label could not be found.");
    return fail("This label is being bought right now. Wait a minute, then refresh the page.");
  }

  let keepClaim = false;
  try {
    const [order] = await db.select().from(orders).where(eq(orders.id, claimed.orderId));
    if (!order) return fail("That order could not be found.");

    if (!claimed.shippoTransactionId) {
      const address = customerAddress(order);
      if (!address) return fail("The shipping address on this order is incomplete, so a label cannot be bought.");
      const presets = await db.select().from(packagePresets);
      const preset = effectivePackage(order, presets);
      if (!preset) return fail("Add a package size first (see the Packages page).");

      const rates = await shippo.getRates({
        to: address,
        parcel: { length: preset.lengthIn, width: preset.widthIn, height: preset.heightIn, weightOz: preset.weightOz },
        isReturn: true,
      });
      const rate = pickRate(rates);
      if (!rate) return fail("Shippo returned no USPS or UPS rates for this return label.");

      const purchase = await shippo.buyLabel(rate.id, `Return for order ${order.id}`);
      if (purchase.status === "ERROR") {
        return fail(`Shippo could not create the label. ${purchase.messages.slice(0, 2).join(" ")} Nothing was charged.`.trim());
      }
      const labelUrlTrusted = isTrustedLabelUrl(purchase.labelUrl);
      try {
        await db
          .update(returnLabels)
          .set({
            shippoTransactionId: purchase.transactionId,
            carrier: rate.provider,
            service: rate.service,
            costCents: rate.amountCents,
            trackingNumber: purchase.trackingNumber,
            trackingUrl: safeTrackingUrl(purchase.trackingUrl),
            labelUrl: labelUrlTrusted ? purchase.labelUrl : null,
          })
          .where(eq(returnLabels.id, labelId));
      } catch (error) {
        reportError(error, {
          label: `RETURN LABEL BOUGHT BUT NOT SAVED: label ${labelId}, Shippo transaction ${purchase.transactionId}`,
        });
        keepClaim = true;
        return fail(
          `A label was bought (Shippo transaction ${purchase.transactionId}) but it could not be saved. Do not try again; ask the developer.`,
        );
      }
      if (!labelUrlTrusted) return untrustedLabelLink(labelId, purchase.transactionId);
    } else if (!claimed.labelUrl) {
      // Bought earlier but still being created: look again.
      const purchase = await shippo.getTransaction(claimed.shippoTransactionId);
      if (purchase.status === "SUCCESS") {
        const labelUrlTrusted = isTrustedLabelUrl(purchase.labelUrl);
        await db
          .update(returnLabels)
          .set({
            trackingNumber: purchase.trackingNumber,
            trackingUrl: safeTrackingUrl(purchase.trackingUrl),
            labelUrl: labelUrlTrusted ? purchase.labelUrl : null,
          })
          .where(eq(returnLabels.id, labelId));
        if (!labelUrlTrusted) return untrustedLabelLink(labelId, purchase.transactionId);
      }
    }
  } catch (error) {
    return fail(friendly(error));
  } finally {
    if (!keepClaim) {
      await db.update(returnLabels).set({ claimedAt: null }).where(eq(returnLabels.id, labelId)).catch(() => undefined);
    }
  }

  const [saved] = await db.select().from(returnLabels).where(eq(returnLabels.id, labelId));
  if (!saved?.labelUrl) {
    return fail("Shippo is still creating the label. Wait a minute, then click Try again below; you will not be charged twice.");
  }
  try {
    await sendReturnLabelEmailOnce(labelId, deps);
  } catch (error) {
    reportError(error, { label: `Return label email ${labelId} failed` });
    return { ok: true, message: 'The label was bought, but the email could not be sent. Use "Resend email".' };
  }
  return { ok: true, message: "Return label bought and emailed to the customer." };
}

/** Shippo gave a label link off its own hosts: it is not saved. The transaction id is, so no second label is bought. */
function untrustedLabelLink(labelId: number, transactionId: string): ReturnLabelResult {
  reportError(new Error("Shippo returned a label link on an unexpected host"), {
    label: `RETURN LABEL BOUGHT BUT NOT SAVED: label ${labelId}, Shippo transaction ${transactionId}`,
  });
  return fail(
    `A label was bought (Shippo transaction ${transactionId}) but its link was not on a Shippo address, so it was not saved. Do not try again; ask the developer.`,
  );
}

function friendly(error: unknown): string {
  if (error instanceof ShippoError) return `${error.message} Nothing was saved.`;
  reportError(error, { label: "Buying a return label failed" });
  return "Something went wrong while buying the label. If a label was bought, clicking Try again will finish it without buying another.";
}

async function loadEmail(label: ReturnLabel, db: Db) {
  const [order] = await db.select().from(orders).where(eq(orders.id, label.orderId));
  if (!order || !label.labelUrl) throw new Error(`Return label ${label.id} is not ready to email`);
  return returnLabelEmail({
    order,
    labelUrl: label.labelUrl,
    trackingNumber: label.trackingNumber,
    trackingUrl: label.trackingUrl,
    carrier: label.carrier,
  });
}

/** Sends the label email unless one already went out. Throws if sending fails (and un-claims). */
export async function sendReturnLabelEmailOnce(labelId: number, deps: Pick<ReturnLabelDeps, "db" | "sendEmail">) {
  const { db } = deps;
  const [claimed] = await db
    .update(returnLabels)
    .set({ emailSentAt: new Date() })
    .where(and(eq(returnLabels.id, labelId), isNull(returnLabels.emailSentAt), isNotNull(returnLabels.labelUrl)))
    .returning();
  if (!claimed) return;
  try {
    await deps.sendEmail(await loadEmail(claimed, db));
  } catch (error) {
    await db.update(returnLabels).set({ emailSentAt: null }).where(eq(returnLabels.id, labelId));
    throw error;
  }
}

/** The "Resend email" button: sends again on purpose. */
export async function resendReturnLabelEmail(
  labelId: number,
  deps: Pick<ReturnLabelDeps, "db" | "sendEmail">,
): Promise<ReturnLabelResult> {
  const [label] = await deps.db.select().from(returnLabels).where(eq(returnLabels.id, labelId));
  if (!label?.labelUrl) return fail("This label is not ready yet.");
  try {
    await deps.sendEmail(await loadEmail(label, deps.db));
    await deps.db.update(returnLabels).set({ emailSentAt: new Date() }).where(eq(returnLabels.id, labelId));
  } catch (error) {
    reportError(error, { label: `Resending return label email ${labelId} failed` });
    return fail("The email could not be sent. Try again in a minute.");
  }
  return { ok: true, message: "Email sent." };
}
