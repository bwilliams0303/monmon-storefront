import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cancelWindowText } from "@/lib/orders/cancel-window";
import { STORE_CONFIG } from "@/lib/store-config";
import {
  STRIPE_SHIPPING_TAX_CODE,
  buildLineItems,
  buildSessionParams,
  buildShippingOptions,
  discountLinesOf,
  subtotalCents,
  type CheckoutItem,
} from "./session-params";

const item = (overrides: Partial<CheckoutItem> = {}): CheckoutItem => ({
  variantId: 7,
  productName: "Classic Tee",
  variantLabel: "Black / M",
  unitPriceCents: 2800,
  onSale: false,
  quantity: 2,
  stripeTaxCode: "txcd_30011000",
  ...overrides,
});

// The usual rules, as they are after the Black Friday free-shipping promotion ends.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

const EXPRESS = STORE_CONFIG.expressShippingRateCents;

function names(options: ReturnType<typeof buildShippingOptions>) {
  return options.map((o) => o.shipping_rate_data?.display_name);
}

function shippingAmount(options: ReturnType<typeof buildShippingOptions>) {
  return options.map((o) => o.shipping_rate_data?.fixed_amount?.amount);
}

describe("buildLineItems", () => {
  it("builds price_data from the item's database values", () => {
    const [line] = buildLineItems([
      item({ unitPriceCents: 1999, stripeTaxCode: "txcd_99999999" }),
    ]);
    expect(line.quantity).toBe(2);
    expect(line.price_data).toMatchObject({
      currency: "usd",
      unit_amount: 1999,
      tax_behavior: "exclusive",
      product_data: {
        name: "Classic Tee",
        description: "Black / M",
        tax_code: "txcd_99999999",
        metadata: { variantId: "7" },
      },
    });
  });

  it("charges a sale item's sale price and marks the product as on sale, for the webhook", () => {
    const [sale, full] = buildLineItems([
      item({ unitPriceCents: 9180, onSale: true }),
      item({ unitPriceCents: 2800 }),
    ]);
    expect(sale.price_data).toMatchObject({
      unit_amount: 9180,
      product_data: { metadata: { variantId: "7", onSale: "1" } },
    });
    expect(full.price_data?.product_data?.metadata).toEqual({ variantId: "7" });
  });

  it("builds the free bandana as a $0 line with a tax code, a note for Stripe's page and a marker for the webhook", () => {
    const [free, rest] = buildLineItems([
      item({ variantId: 9, productName: "Alpine Deer Dog Bandana", variantLabel: "Alpine Deer / One size", unitPriceCents: 0, quantity: 1, free: true }),
      item({ variantId: 9, productName: "Alpine Deer Dog Bandana", variantLabel: "Alpine Deer / One size", unitPriceCents: 1800, quantity: 2 }),
    ]);
    expect(free.quantity).toBe(1);
    expect(free.price_data).toMatchObject({
      unit_amount: 0,
      product_data: {
        description: "Alpine Deer / One size (free with two sets)",
        tax_code: "txcd_30011000",
        metadata: { variantId: "9", freeBandana: "1" },
      },
    });
    expect(rest.price_data).toMatchObject({
      unit_amount: 1800,
      product_data: { description: "Alpine Deer / One size", metadata: { variantId: "9" } },
    });
  });

  it("leaves the free bandana out of what a discount code sees", () => {
    expect(
      discountLinesOf([item({ unitPriceCents: 0, quantity: 1, free: true }), item({ unitPriceCents: 2800, quantity: 2 })]),
    ).toEqual([{ totalCents: 5600, onSale: false }]);
  });

  it("has no price id or client-controlled price field", () => {
    const [line] = buildLineItems([item()]);
    expect(line.price).toBeUndefined();
    expect(Object.keys(line).sort()).toEqual(["price_data", "quantity"]);
  });
});

describe("buildShippingOptions", () => {
  const threshold = STORE_CONFIG.freeShippingThresholdCents;

  it("makes standard free on every order during Black Friday, with express still charged", () => {
    const during = new Date("2026-11-27T12:00:00Z");
    for (const total of [0, 3200, threshold - 1, threshold]) {
      const options = buildShippingOptions(total, during);
      expect(shippingAmount(options)).toEqual([0, EXPRESS]);
      expect(names(options)).toEqual(["Free standard shipping", "Express shipping"]);
      expect(options[0].shipping_rate_data?.metadata).toEqual({ service: "standard" });
    }
    const after = new Date("2026-11-30T07:00:00Z");
    expect(shippingAmount(buildShippingOptions(threshold - 1, after))).toEqual([STORE_CONFIG.shippingFlatRateCents, EXPRESS]);
  });

  it("charges the flat rate below the threshold", () => {
    const options = buildShippingOptions(threshold - 1);
    expect(shippingAmount(options)).toEqual([STORE_CONFIG.shippingFlatRateCents, EXPRESS]);
    expect(names(options)).toEqual(["Standard shipping", "Express shipping"]);
  });

  it("is free at exactly the threshold and above", () => {
    expect(shippingAmount(buildShippingOptions(threshold))).toEqual([0, EXPRESS]);
    expect(shippingAmount(buildShippingOptions(threshold + 5000))).toEqual([0, EXPRESS]);
    expect(names(buildShippingOptions(threshold))).toEqual(["Free standard shipping", "Express shipping"]);
  });

  it("always charges express its own flat price, standard first", () => {
    for (const total of [0, threshold - 1, threshold, threshold * 3]) {
      const options = buildShippingOptions(total);
      expect(options).toHaveLength(2);
      expect(options[1].shipping_rate_data?.fixed_amount?.amount).toBe(1500);
    }
  });

  it("uses the shipping tax code, USD and exclusive tax on both options", () => {
    for (const option of buildShippingOptions(0)) {
      expect(option.shipping_rate_data).toMatchObject({
        type: "fixed_amount",
        tax_code: STRIPE_SHIPPING_TAX_CODE,
        tax_behavior: "exclusive",
        fixed_amount: { currency: "usd" },
      });
    }
  });

  it("tags each option with its service and a delivery estimate that includes packing time", () => {
    const [standard, express] = buildShippingOptions(0);
    expect(standard.shipping_rate_data).toMatchObject({
      metadata: { service: "standard" },
      delivery_estimate: { minimum: { unit: "business_day", value: 4 }, maximum: { unit: "business_day", value: 8 } },
    });
    expect(express.shipping_rate_data).toMatchObject({
      metadata: { service: "express" },
      delivery_estimate: { minimum: { unit: "business_day", value: 3 }, maximum: { unit: "business_day", value: 6 } },
    });
  });
});

describe("buildSessionParams", () => {
  const now = 1_700_000_000;
  const params = buildSessionParams({
    items: [item(), item({ variantId: 8, unitPriceCents: 9900, quantity: 1 })],
    holdIds: [11, 12],
    baseUrl: "https://shop.example.com",
    stage: "staging",
    nowSeconds: now,
  });

  it("sets payment mode, automatic tax and US-only shipping", () => {
    expect(params.mode).toBe("payment");
    expect(params.automatic_tax).toEqual({ enabled: true });
    expect(params.shipping_address_collection).toEqual({ allowed_countries: ["US"] });
  });

  it("has no code box on the Stripe page and no discount when none was applied", () => {
    expect(params).not.toHaveProperty("allow_promotion_codes");
    expect(params).not.toHaveProperty("discounts");
  });

  it("passes the applied code as a discount, still without the Stripe code box", () => {
    const withCode = buildSessionParams({
      items: [item()],
      holdIds: [11],
      baseUrl: "https://shop.example.com",
      stage: "staging",
      discount: { id: 5, kind: "promo", promotionCodeId: "promo_123", percentOff: 10, amountOffCents: null },
      nowSeconds: now,
    });
    expect(withCode.discounts).toEqual([{ promotion_code: "promo_123" }]);
    // Stripe rejects a session that sets both.
    expect(withCode).not.toHaveProperty("allow_promotion_codes");
  });

  describe("a code on a cart with sale items", () => {
    const mixedItems = [
      item({ variantId: 7, unitPriceCents: 9180, quantity: 1, onSale: true }),
      item({ variantId: 8, unitPriceCents: 2800, quantity: 3 }),
    ];
    const build = (discount: Parameters<typeof buildSessionParams>[0]["discount"]) =>
      buildSessionParams({
        items: mixedItems,
        holdIds: [11],
        baseUrl: "https://shop.example.com",
        stage: "staging",
        discount,
        nowSeconds: now,
      });
    const promo = { id: 5, kind: "promo", promotionCodeId: "promo_123", percentOff: 10, amountOffCents: null };

    it("passes the one-off coupon instead of the promotion code, with our code id in the metadata", () => {
      const withCoupon = build({ ...promo, couponId: "co_oneoff" });
      expect(withCoupon.discounts).toEqual([{ coupon: "co_oneoff" }]);
      expect(withCoupon.metadata).toMatchObject({ discountCodeId: "5" });
      expect(withCoupon).not.toHaveProperty("allow_promotion_codes");
    });

    it("keeps today's promotion-code path, and no discountCodeId, when there is no coupon", () => {
      const withPromo = build(promo);
      expect(withPromo.discounts).toEqual([{ promotion_code: "promo_123" }]);
      expect(withPromo.metadata).not.toHaveProperty("discountCodeId");
    });

    it("counts free shipping on the whole-cart total after the code", () => {
      // Items: $91.80 sale + $84 full price = $175.80. A 10% code takes $17.58 off the whole cart:
      // $158.22 is free shipping.
      expect(shippingAmount(build({ ...promo, percentOff: 10 }).shipping_options!)).toEqual([0, EXPRESS]);
      // 30% takes $52.74 (sale item included), leaving $123.06, under the threshold.
      expect(shippingAmount(build({ ...promo, percentOff: 30 }).shipping_options!)).toEqual([
        STORE_CONFIG.shippingFlatRateCents,
        EXPRESS,
      ]);
    });

    it("sends store credit as a promotion code: it covers the sale item too", () => {
      const credit = { id: 6, kind: "store_credit", promotionCodeId: "promo_sc", percentOff: null, amountOffCents: 5000 };
      expect(build(credit).discounts).toEqual([{ promotion_code: "promo_sc" }]);
      expect(build(credit).metadata).not.toHaveProperty("discountCodeId");
    });
  });

  describe("shipping is decided on the items total after the discount", () => {
    const threshold = STORE_CONFIG.freeShippingThresholdCents;
    const build = (
      unitPriceCents: number,
      discount?: { percentOff: number | null; amountOffCents: number | null },
    ) =>
      buildSessionParams({
        items: [item({ unitPriceCents, quantity: 1 })],
        holdIds: [11],
        baseUrl: "https://shop.example.com",
        stage: "staging",
        discount: discount ? { id: 5, kind: "promo", promotionCodeId: "promo_123", ...discount } : undefined,
        nowSeconds: now,
      });

    it("is free at the threshold with no code", () => {
      expect(build(threshold).shipping_options).toEqual(buildShippingOptions(threshold));
      expect(shippingAmount(build(threshold).shipping_options!)).toEqual([0, EXPRESS]);
    });

    it("stays free when a code leaves the total at the threshold", () => {
      const params = build(threshold + 1000, { percentOff: null, amountOffCents: 1000 });
      expect(shippingAmount(params.shipping_options!)).toEqual([0, EXPRESS]);
    });

    it("charges the flat rate when a code takes a $160 cart under the threshold", () => {
      const percent = build(16000, { percentOff: 10, amountOffCents: null });
      expect(shippingAmount(percent.shipping_options!)).toEqual([STORE_CONFIG.shippingFlatRateCents, EXPRESS]);
      const amountOff = build(16000, { percentOff: null, amountOffCents: 1500 });
      expect(shippingAmount(amountOff.shipping_options!)).toEqual([STORE_CONFIG.shippingFlatRateCents, EXPRESS]);
    });
  });

  const submitMessage = () => {
    const submit = params.custom_text?.submit;
    return submit && "message" in submit ? submit.message : "";
  };

  it("tells the shopper they agree to the Terms and Returns policy, with absolute links", () => {
    const message = submitMessage();
    expect(message).toContain(
      "By paying, you agree to our [Terms](https://shop.example.com/policies/terms) and our [Returns & refunds policy](https://shop.example.com/policies/returns).",
    );
    // The agreement comes first, above the cancel and returns summary.
    expect(message.indexOf("By paying")).toBeLessThan(message.indexOf("Changed your mind?"));
  });

  it("tells the shopper about the cancel hour and returns above the Pay button", () => {
    const message = submitMessage();
    expect(message).toContain(
      "Changed your mind? You can cancel within 1 hour of ordering for a full refund. After that, unworn items with tags can be returned within 30 days for store credit.",
    );
    expect(message.length).toBeLessThanOrEqual(1200); // Stripe's limit
  });

  it("collects no phone number, billing address or dashboard-only terms checkbox", () => {
    expect(params).not.toHaveProperty("phone_number_collection");
    expect(params).not.toHaveProperty("billing_address_collection");
    expect(params).not.toHaveProperty("consent_collection");
    expect(params).not.toHaveProperty("custom_fields");
  });

  it("adds nothing to the total beyond the items, two shipping options and automatic tax", () => {
    expect(params.line_items?.every((line) => Object.keys(line).sort().join() === "price_data,quantity")).toBe(true);
    expect(params.shipping_options).toHaveLength(2);
    expect(params.automatic_tax).toEqual({ enabled: true });
  });

  it("words the cancel hour from the config value", () => {
    expect(cancelWindowText(60)).toBe("1 hour");
    expect(cancelWindowText(120)).toBe("2 hours");
    expect(cancelWindowText(90)).toBe("90 minutes");
  });

  it("accepts card payments only (no delayed payment methods)", () => {
    expect(params.allowed_payment_method_types).toEqual(["card"]);
  });

  it("expires at Stripe's 30 minute minimum", () => {
    expect(params.expires_at).toBe(now + 30 * 60);
  });

  it("builds absolute URLs with the session id placeholder", () => {
    expect(params.success_url).toBe(
      "https://shop.example.com/checkout/success?session_id={CHECKOUT_SESSION_ID}",
    );
    expect(params.cancel_url).toBe(
      "https://shop.example.com/checkout/cancel?session_id={CHECKOUT_SESSION_ID}",
    );
  });

  it("records the hold ids and stage, and picks shipping from the subtotal", () => {
    expect(params.metadata).toEqual({ holdIds: "11,12", stage: "staging" });
    // 2 x 2800 + 9900 = 15500
    expect(subtotalCents([item(), item({ unitPriceCents: 9900, quantity: 1 })])).toBe(15500);
    expect(shippingAmount(params.shipping_options ?? [])).toEqual([0, EXPRESS]);
  });

  it("puts the Christmas dates above the shipping address while they apply, and nothing after", () => {
    const shippingText = (nowSeconds: number) =>
      buildSessionParams({
        items: [item()],
        holdIds: [11],
        baseUrl: "https://shop.example.com",
        stage: "staging",
        nowSeconds,
      }).custom_text?.shipping_address;
    const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
    expect(shippingText(at("2026-11-20T12:00:00Z"))).toEqual({
      message: "Order by Dec 14 with standard shipping or Dec 18 with express to get it by Christmas.",
    });
    expect(shippingText(at("2026-12-16T12:00:00Z"))).toEqual({
      message: "Order by Dec 18 with express shipping to get it by Christmas.",
    });
    expect(shippingText(at("2026-12-20T12:00:00Z"))).toBeUndefined();
  });
});

describe("buildSessionParams for a signed-in shopper", () => {
  const base = {
    items: [item()],
    holdIds: [11],
    baseUrl: "https://shop.example.com",
    stage: "development" as const,
    nowSeconds: 1_700_000_000,
  };

  it("prefills the email and stores the customer id in metadata", () => {
    const params = buildSessionParams({ ...base, customer: { id: 42, email: "pat@example.com" } });
    expect(params.customer_email).toBe("pat@example.com");
    expect(params.metadata).toEqual({ holdIds: "11", stage: "development", customerId: "42" });
  });

  it("leaves guests alone: no email, no customer id", () => {
    const params = buildSessionParams(base);
    expect(params).not.toHaveProperty("customer_email");
    expect(params.metadata).toEqual({ holdIds: "11", stage: "development" });
  });
});
