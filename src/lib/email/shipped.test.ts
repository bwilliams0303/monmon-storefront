import { describe, expect, it } from "vitest";
import type { Order, OrderItem } from "@/lib/db/schema";
import { orderShippedEmail } from "./templates";

const order = {
  id: 42,
  viewToken: "5b1f4a0e-8f7a-4c58-9f3a-0d2a4c3b6e11",
  email: "buyer@example.com",
  labelCarrier: "USPS",
  trackingNumber: "9400100000000000000000",
  trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=94001&x=1",
  shippingAddress: { name: "Test Buyer", line1: "123 Fake St", city: "Orem", state: "UT", postalCode: "84057", country: "US" },
} as unknown as Order;
const items = [
  { productName: "Test <Tee>", variantLabel: "Black / M", quantity: 2, unitPriceCents: 2500 },
] as unknown as OrderItem[];

describe("orderShippedEmail", () => {
  it("includes the order number, items, carrier and tracking link in both formats", () => {
    const email = orderShippedEmail({ order, items });

    expect(email.to).toBe("buyer@example.com");
    expect(email.subject).toContain("MM-42");
    for (const body of [email.text, email.html]) {
      expect(body).toContain("MM-42");
      expect(body).toContain("USPS");
      expect(body).toContain("9400100000000000000000");
    }
    expect(email.text).toContain("Track your package: https://tools.usps.com/go/TrackConfirmAction?tLabels=94001&x=1");
    expect(email.html).toContain('href="https://tools.usps.com/go/TrackConfirmAction?tLabels=94001&amp;x=1"');
    expect(email.text).toContain("2 x Test <Tee> (Black / M)");
    expect(email.html).toContain("Test &lt;Tee&gt;");
    expect(email.html).not.toContain("Test <Tee>");
  });

  it("drops a tracking link that is not http(s)", () => {
    const email = orderShippedEmail({
      order: { ...order, trackingUrl: "javascript:alert(1)" },
      items,
    });
    expect(email.html).not.toContain("javascript:");
    expect(email.text).not.toContain("javascript:");
  });
});
