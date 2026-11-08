import { describe, expect, it } from "vitest";
import { buildOrderDraft, parseCustomerId } from "./session";
import { fakeCheckoutSession } from "./test-utils";

describe("parseCustomerId", () => {
  it("accepts positive integer strings", () => {
    expect(parseCustomerId("1")).toBe(1);
    expect(parseCustomerId("42")).toBe(42);
    expect(parseCustomerId("2147483647")).toBe(2147483647);
  });

  it("rejects everything else", () => {
    for (const bad of [
      undefined,
      null,
      "",
      "0",
      "-1",
      "01",
      "1.5",
      "1e3",
      " 7",
      "7 ",
      "abc",
      "2147483648",
      5,
    ]) {
      expect(parseCustomerId(bad), String(bad)).toBeNull();
    }
  });
});

describe("buildOrderDraft customer name", () => {
  const build = (mutate: (session: ReturnType<typeof fakeCheckoutSession>["session"]) => void) => {
    const { session, lines } = fakeCheckoutSession({ id: "cs_1", lines: [{ variantId: 1, quantity: 1 }] });
    mutate(session);
    return buildOrderDraft(session, lines);
  };

  it("prefers customer_details.name", () => {
    expect(build(() => undefined).customerName).toBe("Pat Buyer");
  });

  it("falls back to the shipping name, then to null", () => {
    expect(build((s) => { s.customer_details.name = null as unknown as string; }).customerName).toBe(
      "Pat Shipping",
    );
    expect(
      build((s) => {
        s.customer_details.name = "  ";
        s.collected_information.shipping_details.name = "";
      }).customerName,
    ).toBeNull();
  });
});

describe("buildOrderDraft shipping service", () => {
  const build = (rate: unknown) => {
    const { session, lines } = fakeCheckoutSession({ id: "cs_2", lines: [{ variantId: 1, quantity: 1 }] });
    (session as { shipping_cost: { shipping_rate: unknown } }).shipping_cost.shipping_rate = rate;
    return buildOrderDraft(session, lines);
  };

  it("reads express from the shipping rate's metadata and keeps the rate name", () => {
    const draft = build({ display_name: "Express shipping", metadata: { service: "express" } });
    expect(draft.shippingService).toBe("express");
    expect(draft.shippingRateName).toBe("Express shipping");
  });

  it("reads standard from the metadata", () => {
    expect(build({ display_name: "Free standard shipping", metadata: { service: "standard" } }).shippingService).toBe("standard");
  });

  it("falls back to standard for a missing, unexpanded or odd rate", () => {
    expect(build({ display_name: "Standard shipping" }).shippingService).toBe("standard");
    expect(build("shr_123").shippingService).toBe("standard");
    expect(build({ metadata: { service: "overnight" } }).shippingService).toBe("standard");
    expect(build(null).shippingService).toBe("standard");
  });
});
