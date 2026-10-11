import { LABEL_RATE_PREFERENCE } from "./config";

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

/** Applies LABEL_RATE_PREFERENCE: cheapest preferred-carrier rate, else cheapest overall. */
export function pickRate(rates: readonly ShippoRate[]): ShippoRate | undefined {
  const preferred = rates.filter(
    (rate) => rate.provider.toUpperCase() === LABEL_RATE_PREFERENCE.preferredCarrier,
  );
  return cheapest(preferred) ?? cheapest(rates);
}
