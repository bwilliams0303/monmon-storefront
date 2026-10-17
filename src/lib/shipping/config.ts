/**
 * Label-buying settings.
 *
 * The ship-from address is printed on every label, and carriers return
 * undeliverable packages to it. Validated with Shippo on 2026-10-16 (written in
 * the standardised form it returned). It is only ever sent to Shippo.
 *
 * The email is the owner's ADMIN inbox, for carrier notices only. USPS and UPS
 * labels don't print it; never show it to customers or use it as a support
 * address.
 */
export const SHIP_FROM = {
  name: "Mon Mon",
  street1: "123 Example Ave",
  street2: "Unit 1",
  city: "Orem",
  state: "UT",
  zip: "84057-0000",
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
