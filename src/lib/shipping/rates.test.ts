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

  it("uses the cheapest UPS rate when there is no USPS rate", () => {
    const picked = pickRate([rate("ups2", "UPS", 900), rate("fedex", "FedEx", 300), rate("ups", "UPS", 600)]);
    expect(picked?.id).toBe("ups");
  });

  it("matches carrier names regardless of case", () => {
    expect(pickRate([rate("a", "usps", 500)])?.id).toBe("a");
  });

  it("never picks another carrier, even when it is the only or cheapest option", () => {
    expect(pickRate([rate("fedex", "FedEx", 300), rate("dhl", "DHL Express", 200)])).toBeUndefined();
    expect(pickRate([rate("fedex", "FedEx", 100), rate("ups", "UPS", 700)])?.id).toBe("ups");
  });

  it("breaks price ties with the faster service", () => {
    const picked = pickRate([rate("slow", "USPS", 500, 5), rate("fast", "USPS", 500, 2)]);
    expect(picked?.id).toBe("fast");
  });

  it("returns nothing when there are no rates", () => {
    expect(pickRate([])).toBeUndefined();
  });
});
