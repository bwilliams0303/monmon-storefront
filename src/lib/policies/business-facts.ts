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

/** A range of business days, e.g. 2 to 3. */
type DayRange = { minimum: number; maximum: number };

function describeDays({ minimum, maximum }: DayRange): string {
  return `${minimum} to ${maximum} business days`;
}

function addDays(a: DayRange, b: DayRange): DayRange {
  return { minimum: a.minimum + b.minimum, maximum: a.maximum + b.maximum };
}

/**
 * The delivery-time numbers, written once. The policy wording below and the delivery estimate
 * Stripe shows at checkout (session-params.ts) are both built from these.
 * - processing: how long after purchase an order ships (orders enter our packing queue within 24 hours);
 * - transit: carrier time after shipping. Standard is USPS Ground Advantage, express is USPS
 *   Priority Mail (owner, 2026-11-07).
 */
const PROCESSING_DAYS: DayRange = { minimum: 2, maximum: 3 };
const TRANSIT_DAYS = {
  standard: { minimum: 2, maximum: 5 },
  express: { minimum: 1, maximum: 3 },
} as const satisfies Record<string, DayRange>;

/** Typical purchase-to-door business days (processing plus transit) per shipping service. */
export const DELIVERY_ESTIMATE_BUSINESS_DAYS = {
  standard: addDays(PROCESSING_DAYS, TRANSIT_DAYS.standard),
  express: addDays(PROCESSING_DAYS, TRANSIT_DAYS.express),
} as const;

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
  /** How long after purchase an order ships. Counted from the time of purchase. */
  processingTime: describeDays(PROCESSING_DAYS),
  /** Carrier time after shipping, standard (USPS Ground Advantage). */
  standardTransitTime: describeDays(TRANSIT_DAYS.standard),
  /** Carrier time after shipping, express (USPS Priority Mail). */
  expressTransitTime: describeDays(TRANSIT_DAYS.express),
  /** Typical total, purchase to door: processing plus transit (also the delivery estimate Stripe shows). */
  standardDeliveryTime: describeDays(DELIVERY_ESTIMATE_BUSINESS_DAYS.standard),
  expressDeliveryTime: describeDays(DELIVERY_ESTIMATE_BUSINESS_DAYS.express),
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
