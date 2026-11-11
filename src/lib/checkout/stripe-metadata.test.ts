import { describe, expect, it } from "vitest";
import {
  COUPON_METADATA,
  FLAG_ON,
  LINE_METADATA,
  SESSION_METADATA,
  SHIPPING_RATE_METADATA,
} from "./stripe-metadata.ts";

// Checkout Sessions already in flight (and objects in Stripe) carry these exact strings.
// Changing one breaks every session created before the deploy, so this test pins them.
describe("Stripe metadata keys", () => {
  it("keeps the exact strings", () => {
    expect(SESSION_METADATA).toEqual({
      holdIds: "holdIds",
      stage: "stage",
      customerId: "customerId",
      discountCodeId: "discountCodeId",
    });
    expect(LINE_METADATA).toEqual({ variantId: "variantId", onSale: "onSale", freeBandana: "freeBandana" });
    expect(SHIPPING_RATE_METADATA).toEqual({ service: "service" });
    expect(COUPON_METADATA).toEqual({ discountCodeId: "discountCodeId" });
    expect(FLAG_ON).toBe("1");
  });
});
