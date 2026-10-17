import { describe, expect, it } from "vitest";
import { labelEligibility, printUrl, summarizeResults } from "./helpers";

describe("summarizeResults", () => {
  const numberOf = (id: number) => `MM-${id}`;

  it("counts updated and skipped orders and names each skipped one", () => {
    const notice = summarizeResults(
      [
        { orderId: 1, ok: true },
        { orderId: 2, ok: false, error: "This order has already shipped." },
        { orderId: 3, ok: true },
      ],
      numberOf,
    );
    expect(notice).toEqual({
      tone: "success",
      headline: "2 updated, 1 skipped:",
      problems: ["MM-2: This order has already shipped."],
    });
  });

  it("is an error when nothing changed and plain when nothing was skipped", () => {
    expect(summarizeResults([{ orderId: 4, ok: false, error: "No." }], numberOf).tone).toBe("error");
    expect(summarizeResults([{ orderId: 4, ok: true }], numberOf)).toEqual({
      tone: "success",
      headline: "1 updated.",
      problems: [],
    });
  });
});

describe("labelEligibility", () => {
  const base = {
    paymentStatus: "paid",
    fulfillmentStatus: "unfulfilled",
    packageName: "Small",
    problem: null,
    cancelableUntil: null,
  } as const;

  it("allows an unfulfilled paid order that has a package", () => {
    expect(labelEligibility(base)).toEqual({ ok: true });
  });

  it.each([
    ["on hold", { fulfillmentStatus: "on_hold" }, "on hold"],
    ["shipped", { fulfillmentStatus: "shipped" }, "already shipped"],
    ["refunded", { paymentStatus: "refunded" }, "refunded"],
    ["without a package", { packageName: null }, "package"],
    [
      "that needs splitting",
      { packageName: null, problem: { kind: "needs_splitting", message: "Split the order into two parcels." } },
      "Split the order into two parcels.",
    ],
    [
      "with an item that has no weight",
      { packageName: null, problem: { kind: "missing_measurements", message: "No weight is saved for Tee." } },
      "No weight is saved for Tee.",
    ],
    [
      "inside the customer cancel window",
      { cancelableUntil: "3:45 PM MDT" },
      "The customer can cancel this order until 3:45 PM MDT. You can buy its label after that.",
    ],
  ] as const)("refuses an order %s", (_label, override, text) => {
    const result = labelEligibility({ ...base, ...override });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain(text);
  });
});

describe("printUrl", () => {
  it("links to the print pages with the order ids", () => {
    expect(printUrl("labels", [1, 22, 333])).toBe("/admin/orders/print/labels?ids=1,22,333");
    expect(printUrl("packing-slips", [5])).toBe("/admin/orders/print/packing-slips?ids=5");
  });
});
