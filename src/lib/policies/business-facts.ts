import { SITE_NAME } from "@/lib/site";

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
  /** Where customers send questions, return requests and privacy requests. */
  contactEmail: "[contact email]",
  /** Business mailing address (Orem, Utah). Shown on the Terms page only. */
  mailingAddress: "[Business mailing address, Orem, Utah]",
  /** Days after delivery that a return can be started. */
  returnWindowDays: 30,
  /** Who pays to send a normal (not defective, not our mistake) return back. */
  returnShippingPaidBy: "customer" as "customer" | "shop",
  /** Items that cannot be returned, or "" if every item can. Shown on the Returns page. */
  finalSaleItems: "[Decide which items, if any, are final sale (for example custom or made-to-order items).]",
  /** How long we need to pack an order before it ships. */
  processingTime: "[1 to 3 business days]",
  /** Rough carrier time after shipping (set when the carrier and service are final). */
  transitTime: "[2 to 7 business days]",
  /** Days to refund a return after it arrives back. */
  refundProcessingDays: "[5 to 10 business days]",
  /** Date the policies take effect. Update it whenever the text changes. */
  effectiveDate: "[Effective date]",
  /** State whose law governs the Terms. */
  governingState: "Utah",
  /** County whose courts hear disputes, if the lawyer wants one named. */
  disputeVenue: "[County], Utah",
} as const;
