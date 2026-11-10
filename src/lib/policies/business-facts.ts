import { SITE_NAME } from "@/lib/site";
import { STORE_CONFIG } from "@/lib/store-config";

/** 60 -> "1 hour", 120 -> "2 hours", 90 -> "90 minutes". */
export function describeMinutes(minutes: number): string {
  if (minutes % 60 !== 0) return `${minutes} minutes`;
  const hours = minutes / 60;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

/** True for a value still wrapped in [square brackets], i.e. one the owner hasn't filled in yet. */
export function isPlaceholder(value: string): boolean {
  return value.startsWith("[");
}

/**
 * Every business-specific fact used by the policy pages (src/app/policies/**).
 *
 * TODO (before launch): a lawyer should review the policy pages. This is starter text, not
 * legal advice. The legal name, effective date and dispute venue were given by the owner on
 * 2026-11-07. Values still wrapped in [square brackets] are the owner's open decisions and are
 * visibly unfinished on the live pages on purpose, so they cannot be missed.
 *
 * Shipping prices and the free-standard-shipping threshold are NOT here: they live in
 * src/lib/store-config.ts and the policy pages read them from there. The Christmas order-by
 * dates are in src/lib/holiday-shipping.ts.
 */
export const BUSINESS_FACTS = {
  /** Shown as the name of the shop. */
  storeName: SITE_NAME,
  /** The registered business name (the same one entered in Stripe Tax settings). */
  legalName: "Mon Mon LLC",
  /** How long after ordering a customer can cancel for a full refund (from STORE_CONFIG, so the policy and the code agree). */
  cancelWindow: describeMinutes(STORE_CONFIG.cancelWindowMinutes),
  /** Days after delivery that a return can be started, and that photos of a damaged or wrong item must be sent. */
  returnWindowDays: 30,
  /** Who pays to send a return back. "shop": once we approve a return we email a prepaid label at no cost to the customer. */
  returnShippingPaidBy: "shop" as "customer" | "shop",
  /** Extra items that cannot be returned, or "" if there are none. Worn, washed or untagged items are never returnable (Returns page). */
  finalSaleItems: "[Decide which items, if any, are final sale (for example custom or made-to-order items).]",
  /** How long after purchase an order ships (orders enter our packing queue within 24 hours). Counted from the time of purchase. */
  processingTime: "2 to 3 business days",
  /** Carrier time after shipping, standard (USPS Ground Advantage). Owner, 2026-11-07. */
  standardTransitTime: "2 to 5 business days",
  /** Carrier time after shipping, express (USPS Priority Mail). Owner, 2026-11-07. */
  expressTransitTime: "1 to 3 business days",
  /** Typical total, purchase to door: processing plus transit. Keep in step with the two lines above and processingTime (also the delivery estimate Stripe shows, session-params.ts). */
  standardDeliveryTime: "4 to 8 business days",
  expressDeliveryTime: "3 to 6 business days",
  /** Returns and refunds are handled case by case and resolved within this long of us receiving the return (or the damaged or wrong item). */
  returnProcessingTime: "10 business days",
  /** How long a refund to the card takes to show up after we send it (damaged or wrong items only; other returns get store credit). */
  refundProcessingDays: "5 to 10 business days",
  /** Years order records are kept. After that they are deleted unless there was a purchase or other contact with Mon Mon LLC in the past year. Shown as "5 years" on the Privacy policy. */
  recordRetentionYears: "5",
  /** How quickly we answer a request to see, fix or delete personal information (Privacy policy). */
  privacyRequestTime: "1 to 2 business days",
  /** Date the policies take effect. Update it whenever the text changes. */
  effectiveDate: "November 10, 2026",
  /** State whose law governs the Terms. */
  governingState: "Utah",
  /** Where the business is based. Named only in the "who we are" lines of the Terms and Privacy; never in the footer, emails or marketing copy. */
  basedIn: "Utah County, Utah",
  /** County whose courts hear disputes. */
  disputeVenue: "Utah County, Utah",
} as const;
