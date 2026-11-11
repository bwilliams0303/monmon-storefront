import { describe, expect, it } from "vitest";
import { BUSINESS_FACTS } from "./business-facts";

describe("BUSINESS_FACTS delivery times", () => {
  it("words processing, transit and total delivery exactly as the policy pages show them", () => {
    expect(BUSINESS_FACTS.processingTime).toBe("2 to 3 business days");
    expect(BUSINESS_FACTS.standardTransitTime).toBe("2 to 5 business days");
    expect(BUSINESS_FACTS.expressTransitTime).toBe("1 to 3 business days");
    expect(BUSINESS_FACTS.standardDeliveryTime).toBe("4 to 8 business days");
    expect(BUSINESS_FACTS.expressDeliveryTime).toBe("3 to 6 business days");
  });
});
