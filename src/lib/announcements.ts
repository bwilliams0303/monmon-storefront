/**
 * The messages the rotating banner above the navbar cycles through (src/components/announcement-bar.tsx).
 * Pure, so the dates and the signed-in / store-closed rules are unit-tested. The layout is rendered
 * per request, so a message that has ended disappears on its own after its last day without a deploy.
 */
import { BLACK_FRIDAY, blackFridayActive } from "@/lib/black-friday";
import { formatPriceShort } from "@/lib/catalog/format";
import { utahDate } from "@/lib/holiday-shipping";
import { GIFT_GUIDE_LINK } from "@/lib/nav";
import { STORE_CONFIG } from "@/lib/store-config";

/** Last day of the Pine & Ornament offer; it ends with that day in Utah's time zone. */
export const PINE_SALE_ENDS = "2026-12-31";

export type Announcement = {
  id: string;
  /** Plain words before the link, used only by the store-closed notice. */
  lead?: string;
  /** The words of the link. */
  text: string;
  href: string;
  /** False for links that must never be prefetched (sign-in); the bar then renders a plain <a>. */
  prefetch?: false;
};

export function announcementMessages({
  now,
  signedIn,
  storeClosed,
}: {
  now: Date;
  signedIn: boolean;
  storeClosed: boolean;
}): Announcement[] {
  if (storeClosed) {
    return [
      {
        id: "opening-soon",
        lead: "We're opening soon. Orders aren't open yet.",
        text: "Join the list to hear when we open",
        href: "#join",
      },
    ];
  }

  const messages: Announcement[] = [];
  if (utahDate(now) <= PINE_SALE_ENDS) {
    messages.push({
      id: "pine-sale",
      text: "Pine & Ornament is 15% off through December, with a free bandana when you buy two sets.",
      href: GIFT_GUIDE_LINK.href,
    });
  }
  messages.push({
    id: "free-shipping",
    text: `Free standard shipping on orders of ${formatPriceShort(STORE_CONFIG.freeShippingThresholdCents)} or more.`,
    href: "/policies/shipping",
  });
  // Black Friday week (owner, 2026-11-23): the code reminder takes the account offer's place, for
  // everyone. The account offer comes back by itself when the sale ends.
  if (blackFridayActive(now)) {
    messages.push({
      id: "black-friday",
      text: `Black Friday Sale: ${BLACK_FRIDAY.percentOff}% off all items with the code ${BLACK_FRIDAY.code}.`,
      href: "/collections/all",
    });
  } else if (!signedIn) {
    messages.push({
      id: "account-offer",
      text: `Create an account to get ${STORE_CONFIG.welcomeOfferPercentOff}% off your first order.`,
      href: "/auth/login",
      prefetch: false,
    });
  }
  return messages;
}
