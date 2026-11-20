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

describe("pickRate for a shipping service", () => {
  const withToken = (id: string, provider: string, token: string, amountCents: number): ShippoRate => ({
    ...rate(id, provider, amountCents),
    token,
  });
  const rates = [
    withToken("ga", "USPS", "usps_ground_advantage", 550),
    withToken("pm", "USPS", "usps_priority", 900),
    withToken("pme", "USPS", "usps_priority_express", 2800),
    withToken("ups", "UPS", "ups_ground", 400),
  ];

  it("standard buys USPS Ground Advantage", () => {
    expect(pickRate(rates, "standard")?.id).toBe("ga");
    // Even when another USPS rate is cheaper.
    expect(pickRate([withToken("pm", "USPS", "usps_priority", 300), ...rates.slice(0, 1)], "standard")?.id).toBe("ga");
  });

  it("standard falls back to the cheapest USPS rate when Ground Advantage is missing", () => {
    expect(pickRate(rates.slice(1), "standard")?.id).toBe("pm");
    expect(pickRate([rate("a", "USPS", 700), rate("ups", "UPS", 300)], "standard")?.id).toBe("a");
  });

  it("express buys USPS Priority Mail, not Express Mail or anything cheaper", () => {
    expect(pickRate(rates, "express")?.id).toBe("pm");
  });

  it("express returns nothing when there is no Priority Mail rate", () => {
    expect(pickRate(rates.filter((r) => r.id !== "pm"), "express")).toBeUndefined();
    expect(pickRate([withToken("ups", "UPS", "usps_priority", 500)], "express")).toBeUndefined();
  });
});
