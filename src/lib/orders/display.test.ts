import { describe, expect, it } from "vitest";
import { orderProgress, safeHttpUrl, totalsRows } from "./display";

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
