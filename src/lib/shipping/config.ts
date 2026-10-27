/**
 * Label-buying settings.
 *
 * The ship-from address is printed on every label as the sender and return
 * address, carriers return undeliverable packages to it, and customer return
 * labels are addressed to it. It is the business's PUBLIC address (a private
 * mailbox, which takes USPS and UPS; USPS standardises it as "100 Example St
 * PMB 100, Orem UT 84057-0000", validated with Shippo on 2026-10-26). The
 * owners' home address must never be used here or anywhere customers can see.
 * The Terms page shows the same address (BUSINESS_FACTS.mailingAddress).
 *
 * The email is the owner's ADMIN inbox, for carrier notices only. USPS and UPS
 * labels don't print it; never show it to customers or use it as a support
 * address.
 */
export const SHIP_FROM = {
  name: "Mon Mon",
  street1: "100 Example St",
  street2: "#100",
  city: "Orem",
  state: "UT",
  zip: "84057",
  country: "US",
  phone: "8015550100",
  email: "owner@example.com",
} as const;

/**
 * Which Shippo rate "Buy label" picks: the cheapest rate from the first carrier
 * in this list that returns one. Only these carriers are ever bought; FedEx and
 * any other carrier are ignored even if switched on in Shippo.
 */
export const LABEL_CARRIERS = ["USPS", "UPS"] as const;
