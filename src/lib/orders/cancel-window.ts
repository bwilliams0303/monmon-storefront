// The customer cancel window, as plain functions (no database or server imports) so emails,
// pages, client components and the status rules can all use them. The authoritative check that
// decides whether a cancel or a label purchase may start runs in SQL on the database clock
// (see cancel.ts); these helpers only compute and word the deadline.
// Relative imports with .ts: status.ts imports this and the schema imports status.ts, and the
// schema is loaded by plain-Node scripts.
import { STORE_CONFIG } from "../store-config.ts";

const MINUTE_MS = 60 * 1000;

/** The moment the customer's free-cancel window closes. */
export function cancelDeadline(
  createdAt: Date,
  minutes: number = STORE_CONFIG.cancelWindowMinutes,
): Date {
  return new Date(createdAt.getTime() + minutes * MINUTE_MS);
}

/** The window in words, for customer text: "1 hour", "2 hours", "90 minutes". */
export function cancelWindowText(minutes: number = STORE_CONFIG.cancelWindowMinutes): string {
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  return `${minutes} minutes`;
}

/** Said when the window is over, on the order page and when a late cancel is refused. */
export function cancelWindowPassedText(minutes: number = STORE_CONFIG.cancelWindowMinutes): string {
  return `Cancellation is open for ${cancelWindowText(minutes)} after ordering, and that time has passed for this order.`;
}

const SHOP_ZONE = "America/Denver";
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: SHOP_ZONE,
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
const dayTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: SHOP_ZONE,
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: SHOP_ZONE });

/**
 * A moment in the shop's time zone: "3:45 PM MDT" when it falls on the same calendar day as
 * `reference` (usually now, or when the order was placed), else with the date: "Oct 14, 12:30 AM MDT".
 */
export function formatMoment(moment: Date, reference: Date): string {
  return dayKey.format(moment) === dayKey.format(reference)
    ? timeFormat.format(moment)
    : dayTimeFormat.format(moment);
}

/** Why an admin cannot buy the label yet (shown on the order page, in the bulk dialog and by the server). */
export function labelBlockedByCancelWindow(deadlineText: string): string {
  return `The customer can cancel this order until ${deadlineText}. You can buy its label after that.`;
}

export const LABEL_BLOCKED_BY_CANCEL_CLAIM =
  "The customer is canceling this order, so no label can be bought.";
