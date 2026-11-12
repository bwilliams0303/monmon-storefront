import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { buildOrderDraft, inspectSession, sessionOneOffCodeId } from "@/lib/orders/session";
import { buildSessionParams, type CheckoutItem } from "./session-params";

// The metadata we write when a Checkout Session is created must be what the webhook reads back.
// This builds a session with every kind of metadata, plays it back as Stripe would return it, and
// checks the reader sees everything the writer put in.

const item = (overrides: Partial<CheckoutItem>): CheckoutItem => ({
  variantId: 1,
  productName: "Classic Tee",
  variantLabel: "Black / M",
  unitPriceCents: 2800,
  onSale: false,
  quantity: 1,
  stripeTaxCode: "txcd_99999999",
  ...overrides,
});

const items = [
  item({ variantId: 11, productName: "Full price tee", quantity: 2 }),
  item({ variantId: 12, productName: "Sale tee", unitPriceCents: 1500, onSale: true }),
  item({ variantId: 13, productName: "Bandana", variantLabel: "Dog / S", unitPriceCents: 0, free: true }),
];

function params(stage: "development" | "staging" = "staging") {
  return buildSessionParams({
    items,
    holdIds: [41, 42, 43],
    baseUrl: "https://shop.example.com",
    stage,
    customer: { id: 77, email: "pat@example.com" },
    discount: { id: 9, kind: "promo", promotionCodeId: "promo_1", couponId: "coupon_1", percentOff: 10, amountOffCents: null },
    nowSeconds: 1_700_000_000,
  });
}

/** What the webhook would fetch for the session built from `built`, with express chosen. */
function playBack(built: Stripe.Checkout.SessionCreateParams) {
  const expressRate = built.shipping_options!.map((o) => o.shipping_rate_data!).find((r) => r.display_name === "Express shipping")!;
  const lines = built.line_items!.map((line) => ({
    quantity: line.quantity!,
    price: {
      unit_amount: line.price_data!.unit_amount!,
      product: {
        name: line.price_data!.product_data!.name,
        description: line.price_data!.product_data!.description,
        metadata: line.price_data!.product_data!.metadata,
      },
    },
  }));
  const session = {
    id: "cs_test_round_trip",
    payment_status: "paid",
    currency: "usd",
    metadata: built.metadata,
    discounts: [{ coupon: "coupon_1" }],
    payment_intent: "pi_1",
    amount_subtotal: 7100,
    amount_total: 7900,
    total_details: { amount_discount: 300, amount_tax: 100, amount_shipping: 1500 },
    shipping_cost: {
      amount_subtotal: 1500,
      shipping_rate: { display_name: expressRate.display_name, metadata: expressRate.metadata },
    },
    customer_email: "pat@example.com",
    customer_details: { email: "pat@example.com", name: "Pat", phone: null, address: null },
  };
  return { session, lines };
}

describe("Stripe metadata round trip (writer to reader)", () => {
  it("is ours and paid for the stage that created it", () => {
    const { session } = playBack(params("staging"));
    expect(inspectSession(session, "staging")).toEqual({
      sessionId: "cs_test_round_trip",
      paid: true,
      ours: true,
    });
  });

  it("is not ours on another stage", () => {
    const { session } = playBack(params("staging"));
    expect(inspectSession(session, "development").ours).toBe(false);
    expect(inspectSession(session, "production").ours).toBe(false);
  });

  it("reads back the customer, the one-off coupon's code, every variant, sale and free flags, and the service", () => {
    const { session, lines } = playBack(params());
    const draft = buildOrderDraft(session, lines);

    expect(draft.customerId).toBe(77);
    expect(sessionOneOffCodeId(session)).toBe(9);
    expect(draft.shippingService).toBe("express");
    expect(draft.shippingRateName).toBe("Express shipping");

    expect(draft.lines.map((l) => l.variantId)).toEqual([11, 12, 13]);
    // The code skipped sale items (one-off coupon), so only the sale line is not discounted.
    expect(draft.lines.map((l) => l.discountApplies)).toEqual([true, false, true]);
    // The free bandana line keeps its plain label, without Stripe's note.
    expect(draft.lines[2].variantLabel).toBe("Dog / S");
    expect(draft.lines[2].unitPriceCents).toBe(0);
  });

  it("reads a guest session with a promotion code as guest, nothing skipped, standard shipping", () => {
    const built = buildSessionParams({
      items: [item({ variantId: 11 })],
      holdIds: [41],
      baseUrl: "https://shop.example.com",
      stage: "staging",
      nowSeconds: 1_700_000_000,
    });
    const standard = built.shipping_options![0].shipping_rate_data!;
    const lines = built.line_items!.map((line) => ({
      quantity: line.quantity!,
      price: {
        unit_amount: line.price_data!.unit_amount!,
        product: { ...line.price_data!.product_data!, metadata: line.price_data!.product_data!.metadata },
      },
    }));
    const session = {
      ...playBack(built).session,
      discounts: [],
      shipping_cost: { amount_subtotal: 800, shipping_rate: { display_name: standard.display_name, metadata: standard.metadata } },
    };
    const draft = buildOrderDraft(session, lines);
    expect(draft.customerId).toBeNull();
    expect(sessionOneOffCodeId(session)).toBeNull();
    expect(draft.shippingService).toBe("standard");
  });
});
