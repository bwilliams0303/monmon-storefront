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
 * TODO (before launch): every value below is a PLACEHOLDER. The owner must
 * replace them, and a lawyer should review the policy pages. This is starter
 * text, not legal advice. Values wrapped in [square brackets] are visibly
 * unfinished on the live pages on purpose, so they cannot be missed.
 *
 * Shipping price and free-shipping threshold are NOT here: they live in
 * src/lib/store-config.ts and the shipping page reads them from there.
 */
export const BUSINESS_FACTS = {
  /** Shown as the name of the shop. */
  storeName: SITE_NAME,
  /** The registered business name (the same one entered in Stripe Tax settings). */
  legalName: "[Business legal name]",
  /**
   * Business mailing address, shown on the Terms page only. The public private-mailbox address,
   * the same one printed on shipping labels (SHIP_FROM in src/lib/shipping/config.ts). Never the
   * owners' home address.
   */
  mailingAddress: "100 Example St #100, Orem, UT 84057",
  /** How long after ordering a customer can cancel for a full refund (from STORE_CONFIG, so the policy and the code agree). */
  cancelWindow: describeMinutes(STORE_CONFIG.cancelWindowMinutes),
  /** Days after delivery that a return can be started, and that photos of a damaged or wrong item must be sent. */
  returnWindowDays: 30,
  /** Who pays to send a normal (not our mistake) return back. For our mistakes we always send a prepaid label. */
  returnShippingPaidBy: "customer" as "customer" | "shop",
  /** Extra items that cannot be returned, or "" if there are none. Worn, washed or untagged items are never returnable (Returns page). */
  finalSaleItems: "[Decide which items, if any, are final sale (for example custom or made-to-order items).]",
  /** How long we need to pack an order before it ships. */
  processingTime: "[1 to 3 business days]",
  /** Rough carrier time after shipping (set when the carrier and service are final). */
  transitTime: "[2 to 7 business days]",
  /** How long after we receive a return (or the item that was damaged or wrong) we send the store credit code or the card refund. */
  returnProcessingTime: "[3 to 5 business days]",
  /** How long a refund to the card takes to show up after we send it (damaged or wrong items only; other returns get store credit). */
  refundProcessingDays: "[5 to 10 business days]",
  /** Years order records are kept for tax law. Shown as "[7] years" on the Privacy policy. */
  recordRetentionYears: "[7]",
  /** How quickly we answer a request to see, fix or delete personal information (Privacy policy). */
  privacyRequestTime: "[30 days]",
  /** Date the policies take effect. Update it whenever the text changes. */
  effectiveDate: "[Effective date]",
  /** State whose law governs the Terms. */
  governingState: "Utah",
  /** County whose courts hear disputes, if the lawyer wants one named. */
  disputeVenue: "[County], Utah",
} as const;
