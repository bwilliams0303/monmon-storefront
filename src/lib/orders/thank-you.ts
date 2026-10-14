import "server-only";
import { and, eq, isNull, notExists } from "drizzle-orm";
import { formatPrice } from "@/lib/catalog/format";
import { discountCodes, orders, type Db } from "@/lib/db";
import { formatMoment } from "./cancel-window";
import { formatOrderDate } from "./display";

/** The order's thank-you code, worded for the order page. */
export type ThankYouView = {
  code: string;
  /** "10% off your next order" */
  value: string;
  /** "One use. It works from 3:45 PM MDT until Dec 12, 2026." */
  note: string;
};

/**
 * The thank-you code issued for this order, or null when there is none, it was switched off
 * (the order was canceled or refunded), or it has been used.
 */
export async function getThankYouView(
  db: Db,
  orderId: number,
  now: Date = new Date(),
): Promise<ThankYouView | null> {
  const [row] = await db
    .select()
    .from(discountCodes)
    .where(
      and(
        eq(discountCodes.kind, "thank_you"),
        eq(discountCodes.sourceOrderId, orderId),
        isNull(discountCodes.deactivatedReason),
        notExists(
          db.select({ id: orders.id }).from(orders).where(eq(orders.discountCodeId, discountCodes.id)),
        ),
      ),
    );
  if (!row || (row.expiresAt && row.expiresAt.getTime() <= now.getTime())) return null;

  const amount =
    row.percentOff !== null ? `${row.percentOff}% off` : `${formatPrice(row.amountOffCents ?? 0)} off`;
  const starts =
    row.activatesAt && row.activatesAt.getTime() > now.getTime()
      ? `works from ${formatMoment(row.activatesAt, now)}`
      : "works now";
  const ends = row.expiresAt ? ` until ${formatOrderDate(row.expiresAt)}` : "";
  return { code: row.code, value: `${amount} your next order`, note: `One use. It ${starts}${ends}.` };
}
