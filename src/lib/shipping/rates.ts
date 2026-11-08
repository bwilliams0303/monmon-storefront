import { LABEL_CARRIERS } from "./config";
import type { ShippingService } from "@/lib/shipping/service";

export type ShippoRate = {
  id: string;
  /** Carrier, e.g. "USPS". */
  provider: string;
  /** Service level, e.g. "Priority Mail". */
  service: string;
  /** Shippo's service level token, e.g. "usps_priority". Absent in older fakes and when Shippo sends none. */
  token?: string;
  amountCents: number;
  estimatedDays: number | null;
};

function cheapest(rates: readonly ShippoRate[]): ShippoRate | undefined {
  return [...rates].sort(
    (a, b) =>
      a.amountCents - b.amountCents ||
      (a.estimatedDays ?? Infinity) - (b.estimatedDays ?? Infinity),
  )[0];
}

/** Shippo service level tokens for the two shipping services we sell. */
export const SERVICE_TOKENS: Record<ShippingService, string> = {
  standard: "usps_ground_advantage",
  express: "usps_priority",
};

/**
 * The rate a label is bought with.
 * - No service (return labels): the cheapest rate from the first of LABEL_CARRIERS that has one.
 * - "standard": USPS Ground Advantage; if Shippo has none, the cheapest USPS (then UPS) rate.
 * - "express": USPS Priority Mail only. If Shippo has none this returns undefined, so the caller
 *   refuses rather than buying a slower label for a customer who paid for express.
 * Never any other carrier.
 */
export function pickRate(rates: readonly ShippoRate[], service?: ShippingService): ShippoRate | undefined {
  if (service) {
    const usps = rates.filter((rate) => rate.provider.toUpperCase() === "USPS");
    const wanted = cheapest(usps.filter((rate) => rate.token === SERVICE_TOKENS[service]));
    if (wanted || service === "express") return wanted;
  }
  for (const carrier of LABEL_CARRIERS) {
    const picked = cheapest(rates.filter((rate) => rate.provider.toUpperCase() === carrier));
    if (picked) return picked;
  }
  return undefined;
}
