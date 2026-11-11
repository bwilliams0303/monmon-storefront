import { describe, expect, it } from "vitest";
import { CHRISTMAS_SHIPPING, christmasShippingNotice } from "./holiday-shipping";

const FULL = "Order by Dec 14 with standard shipping or Dec 18 with express to get it by Christmas.";
const EXPRESS_ONLY = "Order by Dec 18 with express shipping to get it by Christmas.";

describe("christmasShippingNotice", () => {
  it("shows the full line before and through Dec 14 (Utah time)", () => {
    expect(christmasShippingNotice(new Date("2026-11-07T12:00:00Z"))).toBe(FULL);
    // 2026-12-14 23:59 MST = 2026-12-15 06:59 UTC
    expect(christmasShippingNotice(new Date("2026-12-15T06:59:00Z"))).toBe(FULL);
  });

  it("switches to express only after the end of Dec 14", () => {
    expect(christmasShippingNotice(new Date("2026-12-15T07:00:00Z"))).toBe(EXPRESS_ONLY);
    expect(christmasShippingNotice(new Date("2026-12-17T12:00:00Z"))).toBe(EXPRESS_ONLY);
    // 2026-12-18 23:59 MST
    expect(christmasShippingNotice(new Date("2026-12-19T06:59:00Z"))).toBe(EXPRESS_ONLY);
  });

  it("shows nothing after the end of Dec 18", () => {
    expect(christmasShippingNotice(new Date("2026-12-19T07:00:00Z"))).toBeNull();
    expect(christmasShippingNotice(new Date("2027-01-10T12:00:00Z"))).toBeNull();
  });
});

describe("CHRISTMAS_SHIPPING labels", () => {
  it("shows the cutoff dates as short labels for the shipping policy", () => {
    expect(CHRISTMAS_SHIPPING.standardCutoffLabel).toBe("Dec 14");
    expect(CHRISTMAS_SHIPPING.expressCutoffLabel).toBe("Dec 18");
  });
});
