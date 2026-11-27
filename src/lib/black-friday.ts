// The Black Friday 2026 sale (owner, 2026-11-22): 35% off everything with the code BLACK35, through
// the end of November 29. While it runs, every visitor gets the Black Friday popup and the
// create-an-account popup is off (src/components/site-popup.tsx); afterwards the account popup
// comes back by itself. No server-only imports: the e2e tests read this file too.
//
// The code itself is made in /admin/discounts. Its own expiry there is what stops the discount;
// the date here only decides which popup shows.

export const BLACK_FRIDAY = {
  code: "BLACK35",
  percentOff: 35,
  /** The first moment after the sale: midnight ending November 29, Mountain Time. */
  endsAt: new Date("2026-11-30T07:00:00Z"),
  /** Shown in the popup's small print. */
  endsLabel: "Sunday, November 29",
} as const;

/** True until the sale's last day is over. */
export function blackFridayActive(now: Date = new Date()): boolean {
  return now.getTime() < BLACK_FRIDAY.endsAt.getTime();
}

/**
 * Black Friday free shipping (owner, 2026-11-26): until the sale ends, standard shipping is free on
 * every order, whatever its total. Express still costs its flat rate. The $150 rule comes back by
 * itself when the sale ends. Read by the checkout's shipping options, the cart, the product page,
 * the policy pages and the banner, so they can never disagree.
 */
export function freeShippingForAllActive(now: Date = new Date()): boolean {
  return blackFridayActive(now);
}

/** The localStorage key holding when the Black Friday popup was closed (shared with the e2e tests). */
export const BLACK_FRIDAY_POPUP_STORAGE_KEY = "monmon:black-friday-2026-dismissed-at";
