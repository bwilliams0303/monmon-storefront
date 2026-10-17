/**
 * Label-buying settings.
 *
 * TODO: the ship-from address below is a PLACEHOLDER. Replace it with the real
 * Orem, UT business address before buying any live label (Shippo prints it on
 * the label and carriers return undeliverable packages to it).
 */
export const SHIP_FROM = {
  name: "MonMon (placeholder)",
  street1: "123 Placeholder St",
  city: "Orem",
  state: "UT",
  zip: "84057",
  country: "US",
  phone: "8015550100",
  email: "shipping@example.com",
} as const;

/**
 * Which Shippo rate "Buy label" picks: the cheapest rate from the first carrier
 * in this list that returns one. Only these carriers are ever bought; FedEx and
 * any other carrier are ignored even if switched on in Shippo.
 */
export const LABEL_CARRIERS = ["USPS", "UPS"] as const;
