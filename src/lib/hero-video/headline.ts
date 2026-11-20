import { SHOP_TIME_ZONE } from "@/lib/store-config";

export const CHRISTMAS_HEADLINE = "Christmas morning, all in one print.";
export const EVERYDAY_HEADLINE = "The whole family, in one print.";

/** The Christmas headline runs from this Utah date (month-day) through 31 December. */
const CHRISTMAS_SEASON_START = "11-01";

/** Today's date in Utah as YYYY-MM-DD (same approach as src/lib/holiday-shipping.ts). */
function utahDate(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: SHOP_TIME_ZONE }).format(now);
}

/** Christmas headline through 31 Dec (Utah time); the everyday one from 1 Jan until the next season. */
export function heroHeadline(now: Date = new Date()): string {
  const monthDay = utahDate(now).slice(5);
  return monthDay >= CHRISTMAS_SEASON_START ? CHRISTMAS_HEADLINE : EVERYDAY_HEADLINE;
}
