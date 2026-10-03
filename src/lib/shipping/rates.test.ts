import { describe, expect, it } from "vitest";
import { pickRate, type ShippoRate } from "./rates";

const rate = (id: string, provider: string, amountCents: number, estimatedDays: number | null = 3): ShippoRate => ({
  id,
  provider,
  service: "Service",
  amountCents,
  estimatedDays,
});

describe("pickRate", () => {
  it("prefers the cheapest USPS rate even when another carrier is cheaper", () => {
    const picked = pickRate([rate("ups", "UPS", 400), rate("pm", "USPS", 900), rate("ga", "USPS", 550)]);
    expect(picked?.id).toBe("ga");
  });

  it("falls back to the cheapest rate overall when there is no USPS rate", () => {
    const picked = pickRate([rate("fedex", "FedEx", 800), rate("ups", "UPS", 600)]);
    expect(picked?.id).toBe("ups");
  });

  it("breaks price ties with the faster service", () => {
    const picked = pickRate([rate("slow", "USPS", 500, 5), rate("fast", "USPS", 500, 2)]);
    expect(picked?.id).toBe("fast");
  });

  it("returns nothing when there are no rates", () => {
    expect(pickRate([])).toBeUndefined();
  });
});
