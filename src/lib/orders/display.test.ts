import { describe, expect, it } from "vitest";
import { addressLines, orderProgress, safeHttpUrl, totalsRows } from "./display";

describe("safeHttpUrl", () => {
  it("keeps http and https links", () => {
    expect(safeHttpUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeHttpUrl("http://example.com/")).toBe("http://example.com/");
  });

  it("drops anything else", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,hi")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

describe("orderProgress", () => {
  it("maps fulfillment to received, shipped or canceled; on hold reads as received", () => {
    expect(orderProgress({ paymentStatus: "paid", fulfillmentStatus: "unfulfilled" }).headline).toBe("Received");
    expect(orderProgress({ paymentStatus: "paid", fulfillmentStatus: "on_hold" }).headline).toBe("Received");
    expect(orderProgress({ paymentStatus: "paid", fulfillmentStatus: "shipped" }).headline).toBe("Shipped");
    expect(orderProgress({ paymentStatus: "paid", fulfillmentStatus: "canceled" }).headline).toBe("Canceled");
  });

  it("adds the refund state", () => {
    expect(orderProgress({ paymentStatus: "paid", fulfillmentStatus: "shipped" }).refund).toBeNull();
    expect(orderProgress({ paymentStatus: "refunded", fulfillmentStatus: "canceled" }).refund).toBe("Refunded");
    expect(orderProgress({ paymentStatus: "partially_refunded", fulfillmentStatus: "shipped" }).refund).toBe(
      "Partially refunded",
    );
  });
});

describe("totalsRows", () => {
  it("skips the discount row when there is no discount and ends with the total", () => {
    const rows = totalsRows({
      subtotalCents: 5000,
      discountCents: 0,
      shippingCents: 0,
      shippingRateName: null,
      taxCents: 250,
      totalCents: 5250,
    });
    expect(rows.map(([label]) => label)).toEqual(["Subtotal", "Shipping", "Tax", "Total"]);
    expect(rows[rows.length - 1]).toEqual(["Total", "$52.50"]);
  });
});

describe("totalsRows as the admin order page uses it", () => {
  const base = {
    subtotalCents: 5000,
    discountCents: 0,
    shippingCents: 800,
    shippingRateName: null as string | null,
    taxCents: 250,
    totalCents: 6050,
  };

  it("lists every row, with the named shipping service and a discount, and ends with the total", () => {
    expect(
      totalsRows({ ...base, discountCents: 500, shippingRateName: "Standard", totalCents: 5550 }),
    ).toEqual([
      ["Subtotal", "$50.00"],
      ["Discount", "-$5.00"],
      ["Shipping (Standard)", "$8.00"],
      ["Tax", "$2.50"],
      ["Total", "$55.50"],
    ]);
  });

  it("keeps shipping and tax rows when they are zero, and has no discount row without a discount", () => {
    expect(totalsRows({ ...base, shippingCents: 0, taxCents: 0, totalCents: 5000 })).toEqual([
      ["Subtotal", "$50.00"],
      ["Shipping", "$0.00"],
      ["Tax", "$0.00"],
      ["Total", "$50.00"],
    ]);
  });

  it("does not subtract refunds: the total row is always the amount charged", () => {
    // Refunds live in the order's payment status, not in the totals block.
    expect(totalsRows({ ...base }).at(-1)).toEqual(["Total", "$60.50"]);
  });
});

describe("addressLines", () => {
  const address = {
    name: "Pat Doe",
    line1: "1 Main St",
    line2: "Apt 2",
    city: "Orem",
    state: "UT",
    postalCode: "84057",
    country: "US",
    phone: "555-0100",
  };

  it("returns the name, street lines, city line and country, without the phone", () => {
    expect(addressLines({ shippingAddress: address })).toEqual([
      "Pat Doe",
      "1 Main St",
      "Apt 2",
      "Orem, UT, 84057",
      "US",
    ]);
  });

  it("skips empty parts and returns nothing without an address", () => {
    expect(addressLines({ shippingAddress: { ...address, line2: undefined, state: undefined } })).toEqual([
      "Pat Doe",
      "1 Main St",
      "Orem, 84057",
      "US",
    ]);
    expect(addressLines({ shippingAddress: null })).toEqual([]);
  });
});

describe("orderNumber", () => {
  it("is MM- plus the order id, with no padding", async () => {
    const { orderNumber } = await import("./display");
    expect(orderNumber({ id: 7 })).toBe("MM-7");
    expect(orderNumber({ id: 1497 })).toBe("MM-1497");
  });

  it("is the same function the email templates export", async () => {
    const display = await import("./display");
    const templates = await import("@/lib/email/templates");
    expect(templates.orderNumber).toBe(display.orderNumber);
  });
});
