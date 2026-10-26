import { LABEL_CARRIERS } from "./config";

export type ShippoRate = {
  id: string;
  /** Carrier, e.g. "USPS". */
  provider: string;
  /** Service level, e.g. "Priority Mail". */
  service: string;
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

/** Cheapest rate from the first of LABEL_CARRIERS that has one; never any other carrier. */
export function pickRate(rates: readonly ShippoRate[]): ShippoRate | undefined {
  for (const carrier of LABEL_CARRIERS) {
    const picked = cheapest(rates.filter((rate) => rate.provider.toUpperCase() === carrier));
    if (picked) return picked;
  }
  return undefined;
}
