import { describe, expect, it } from "vitest";
import { isStripeTestMode, stripeDashboardUrl } from "./stripe-dashboard";

describe("stripeDashboardUrl", () => {
  it("points test keys at the test dashboard", () => {
    expect(stripeDashboardUrl("payments/pi_123", "sk_test_abc")).toBe(
      "https://dashboard.stripe.com/test/payments/pi_123",
    );
  });

  it("points live keys at the live dashboard", () => {
    expect(stripeDashboardUrl("payments/pi_123", "sk_live_abc")).toBe(
      "https://dashboard.stripe.com/payments/pi_123",
    );
  });

  it("tolerates a leading slash in the path", () => {
    expect(stripeDashboardUrl("/payments/pi_123", "sk_live_abc")).toBe(
      "https://dashboard.stripe.com/payments/pi_123",
    );
  });

  it("reports test mode from the key", () => {
    expect(isStripeTestMode("sk_test_abc")).toBe(true);
    expect(isStripeTestMode("sk_live_abc")).toBe(false);
    expect(isStripeTestMode("rk_test_abc")).toBe(true);
    expect(isStripeTestMode("rk_live_abc")).toBe(false);
  });
});
