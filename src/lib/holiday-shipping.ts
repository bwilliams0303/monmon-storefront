/**
 * Christmas order-by dates (owner, 2026-11-07). One place, so the shop pages, the cart, Stripe
 * Checkout and the shipping policy always agree. Each cutoff is the END of that day in Utah's time
 * zone. Pages that show the notice are rendered per request (the root layout is force-dynamic), so
 * it disappears on its own after the last cutoff without a deploy.
 */
import { SHOP_TIME_ZONE } from "@/lib/store-config";

const MONTH_ABBREVIATIONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-14" -> "Dec 14". Works on the text, so no time zone can change it. */
function cutoffLabel(isoDate: string): string {
  const [, month, day] = isoDate.split("-").map(Number);
  return `${MONTH_ABBREVIATIONS[month - 1]} ${day}`;
}

const STANDARD_CUTOFF = "2026-12-14";
const EXPRESS_CUTOFF = "2026-12-18";

export const CHRISTMAS_SHIPPING = {
  /** Last day to order with standard shipping and get it by Christmas. */
  standardCutoff: STANDARD_CUTOFF,
  /** Last day to order with express shipping and get it by Christmas. */
  expressCutoff: EXPRESS_CUTOFF,
  standardCutoffLabel: cutoffLabel(STANDARD_CUTOFF),
  expressCutoffLabel: cutoffLabel(EXPRESS_CUTOFF),
} as const;

/** Today's date in Utah as YYYY-MM-DD (the ISO-like "sv-SE" format sorts as text). */
export function utahDate(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: SHOP_TIME_ZONE }).format(now);
}

/**
 * The Christmas shipping line for right now, or null when it no longer applies.
 * Through Dec 14: both dates. Dec 15 to 18: express only. After Dec 18: nothing.
 */
export function christmasShippingNotice(now: Date = new Date()): string | null {
  const today = utahDate(now);
  const { standardCutoff, expressCutoff, standardCutoffLabel, expressCutoffLabel } = CHRISTMAS_SHIPPING;
  if (today <= standardCutoff) {
    return `Order by ${standardCutoffLabel} with standard shipping or ${expressCutoffLabel} with express to get it by Christmas.`;
  }
  if (today <= expressCutoff) {
    return `Order by ${expressCutoffLabel} with express shipping to get it by Christmas.`;
  }
  return null;
}
