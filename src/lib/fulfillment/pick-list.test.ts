import { describe, expect, it } from "vitest";
import { buildPickList, splitVariantLabel } from "./pick-list";
import type { PrintableItem, PrintableOrder } from "./types";

const order = (id: number, items: PrintableItem[], extra: Partial<PrintableOrder> = {}): PrintableOrder => ({
  id,
  createdAt: new Date("2026-10-01T12:00:00Z"),
  customerName: "Test",
  shippingAddress: null,
  shippingRateName: null,
  shippingService: "standard",
  fulfillmentStatus: "unfulfilled",
  labelUrl: null,
  items,
  ...extra,
});

const item = (productName: string, variantLabel: string, quantity: number, sku?: string): PrintableItem => ({
  productName,
  variantLabel,
  quantity,
  sku: sku ?? `${productName}-${variantLabel}`,
});

describe("splitVariantLabel", () => {
  it("splits color and size", () => {
    expect(splitVariantLabel("Heather Gray / M")).toEqual({ color: "Heather Gray", size: "M" });
  });
  it("splits on the last separator", () => {
    expect(splitVariantLabel("Black / White / XL")).toEqual({ color: "Black / White", size: "XL" });
  });
  it("handles a label with no size", () => {
    expect(splitVariantLabel("Default")).toEqual({ color: "Default", size: "" });
  });
});

describe("buildPickList", () => {
  it("aggregates quantities by SKU and lists the orders needing it", () => {
    const rows = buildPickList([
      order(1, [item("Tee", "Black / M", 2, "T-BLK-M")]),
      order(2, [item("Tee", "Black / M", 3, "T-BLK-M"), item("Tee", "Black / L", 1, "T-BLK-L")]),
      order(3, [item("Tee", "Black / M", 1, "T-BLK-M")]),
    ]);
    expect(rows).toHaveLength(2);
    const m = rows.find((r) => r.sku === "T-BLK-M")!;
    expect(m.quantity).toBe(6);
    expect(m.orders).toEqual(["MM-1", "MM-2", "MM-3"]);
    expect(rows.find((r) => r.sku === "T-BLK-L")!.orders).toEqual(["MM-2"]);
  });

  it("lists an order once even when it has the SKU on two lines", () => {
    const rows = buildPickList([order(1, [item("Tee", "Black / M", 1, "S"), item("Tee", "Black / M", 2, "S")])]);
    expect(rows[0]).toMatchObject({ quantity: 3, orders: ["MM-1"] });
  });

  it("sorts by product, then color, then size in S/M/L/XL order", () => {
    const rows = buildPickList([
      order(1, [
        item("Tee", "Sage / XL", 1),
        item("Tee", "Sage / S", 1),
        item("Hoodie", "Sage / M", 1),
        item("Tee", "Black / L", 1),
        item("Tee", "Sage / L", 1),
        item("Tee", "Sage / M", 1),
        item("Tee", "Sage / 2XL", 1),
        item("Tee", "Sage / One Size", 1),
        item("Tee", "Black / S", 1),
      ]),
    ]);
    expect(rows.map((r) => `${r.productName} ${r.color} ${r.size}`)).toEqual([
      "Hoodie Sage M",
      "Tee Black S",
      "Tee Black L",
      "Tee Sage S",
      "Tee Sage M",
      "Tee Sage L",
      "Tee Sage XL",
      "Tee Sage 2XL",
      "Tee Sage One Size",
    ]);
  });

  it("skips canceled orders", () => {
    const rows = buildPickList([
      order(1, [item("Tee", "Black / M", 2, "A")]),
      order(2, [item("Tee", "Black / M", 5, "A")], { fulfillmentStatus: "canceled" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 2, orders: ["MM-1"] });
  });

  it("returns nothing for no orders", () => {
    expect(buildPickList([])).toEqual([]);
  });
});
