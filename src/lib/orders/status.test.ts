import { describe, expect, it } from "vitest";
import {
  FULFILLMENT_STATUSES,
  FULFILLMENT_STATUS_LABELS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  canBuyLabel,
  canTransitionFulfillment,
  customerStatusLabel,
  type FulfillmentStatus,
  type PaymentStatus,
} from "./status";

const order = (
  fulfillmentStatus: FulfillmentStatus,
  paymentStatus: PaymentStatus = "paid",
  shippoTransactionId: string | null = null,
) => ({ fulfillmentStatus, paymentStatus, shippoTransactionId });

describe("status values", () => {
  it("has a label for every value", () => {
    for (const s of PAYMENT_STATUSES) expect(PAYMENT_STATUS_LABELS[s]).toBeTruthy();
    for (const s of FULFILLMENT_STATUSES) expect(FULFILLMENT_STATUS_LABELS[s]).toBeTruthy();
  });
});

describe("canBuyLabel", () => {
  const cases = PAYMENT_STATUSES.flatMap((payment) =>
    FULFILLMENT_STATUSES.map((fulfillment) => [payment, fulfillment] as const),
  );

  it.each(cases)("payment %s + fulfillment %s", (payment, fulfillment) => {
    const allowed = fulfillment === "unfulfilled" && payment !== "refunded";
    const result = canBuyLabel({ paymentStatus: payment, fulfillmentStatus: fulfillment });
    expect(result.ok).toBe(allowed);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(10);
  });

  it("explains that an on-hold order is on hold", () => {
    const result = canBuyLabel(order("on_hold"));
    expect(result.ok ? "" : result.reason).toContain("on hold");
  });
});

describe("canBuyLabel and the customer's cancel window", () => {
  const placed = new Date("2026-10-13T18:00:00Z"); // 12:00 PM MDT
  const paid = { paymentStatus: "paid", fulfillmentStatus: "unfulfilled" } as const;

  it("refuses inside the window, naming the deadline", () => {
    const result = canBuyLabel({ ...paid, createdAt: placed }, new Date("2026-10-13T18:59:59Z"));
    expect(result).toEqual({
      ok: false,
      reason: "The customer can cancel this order until 1:00 PM MDT. You can buy its label after that.",
    });
  });

  it("allows it from the moment the window ends", () => {
    expect(canBuyLabel({ ...paid, createdAt: placed }, new Date("2026-10-13T19:00:00Z"))).toEqual({ ok: true });
    expect(canBuyLabel({ ...paid, createdAt: placed }, new Date("2026-10-14T10:00:00Z"))).toEqual({ ok: true });
  });

  it("gives the date when the window ends on another day", () => {
    const late = new Date("2026-10-14T05:30:00Z"); // 11:30 PM MDT
    const result = canBuyLabel({ ...paid, createdAt: late }, new Date("2026-10-14T05:45:00Z"));
    expect(result.ok ? "" : result.reason).toContain("until Oct 14, 12:30 AM MDT");
  });

  it("refuses an order the customer is canceling, even after the window", () => {
    const result = canBuyLabel({ ...paid, createdAt: placed, cancelClaimedAt: new Date() }, new Date("2026-10-15T00:00:00Z"));
    expect(result.ok ? "" : result.reason).toContain("is canceling this order");
  });

  it("does not look at the window when no placed time is given", () => {
    expect(canBuyLabel(paid)).toEqual({ ok: true });
  });
});

describe("canTransitionFulfillment", () => {
  // Every allowed (from -> to) in the spec; anything else must be refused.
  type Case = { from: FulfillmentStatus; to: FulfillmentStatus; payment: PaymentStatus; label: boolean };
  const allowed = (c: Case): boolean => {
    if (c.from === "canceled" || c.from === c.to) return false;
    if (c.to === "on_hold") return c.from === "unfulfilled";
    if (c.to === "unfulfilled") return c.from === "on_hold" || (c.from === "shipped" && !c.label);
    if (c.to === "shipped") return !c.label; // unfulfilled | on_hold, shipped without a label
    // to === canceled
    return c.from !== "shipped" && c.payment === "refunded";
  };

  const cases: Case[] = [];
  for (const from of FULFILLMENT_STATUSES)
    for (const to of FULFILLMENT_STATUSES)
      for (const payment of PAYMENT_STATUSES)
        for (const label of [false, true]) cases.push({ from, to, payment, label });

  it.each(cases)("$from -> $to (payment $payment, label bought: $label)", (c) => {
    const result = canTransitionFulfillment(order(c.from, c.payment, c.label ? "tx_1" : null), c.to);
    expect(result.ok).toBe(allowed(c));
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(10);
  });

  it("gives specific reasons", () => {
    const reason = (o: ReturnType<typeof order>, to: FulfillmentStatus) => {
      const r = canTransitionFulfillment(o, to);
      return r.ok ? "" : r.reason;
    };
    expect(reason(order("unfulfilled", "paid"), "canceled")).toContain("fully refunded");
    expect(reason(order("canceled", "refunded"), "unfulfilled")).toContain("canceled");
    expect(reason(order("shipped", "paid", "tx_1"), "unfulfilled")).toContain("label");
    expect(reason(order("unfulfilled", "paid", "tx_1"), "shipped")).toContain("Buy label");
  });
});

describe("customerStatusLabel", () => {
  it("reads like 'Paid · Shipped' and hides the internal hold", () => {
    expect(customerStatusLabel(order("shipped"))).toBe("Paid · Shipped");
    expect(customerStatusLabel(order("shipped", "partially_refunded"))).toBe(
      "Partially refunded · Shipped",
    );
    expect(customerStatusLabel(order("canceled", "refunded"))).toBe("Refunded · Canceled");
    expect(customerStatusLabel(order("on_hold"))).toBe(customerStatusLabel(order("unfulfilled")));
  });
});
