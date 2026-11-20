/** The two shipping services sold at checkout. Stored on each order (orders.shipping_service). */
export const SHIPPING_SERVICES = ["standard", "express"] as const;
export type ShippingService = (typeof SHIPPING_SERVICES)[number];

/** Anything that is not "express" is standard (orders from before express existed, odd metadata). */
export function parseShippingService(value: unknown): ShippingService {
  return value === "express" ? "express" : "standard";
}
