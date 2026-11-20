import { orderNumber } from "@/lib/orders/display";
import type { PrintableOrder } from "./types";

export type PickListRow = {
  sku: string;
  productName: string;
  color: string;
  size: string;
  quantity: number;
  /** Order numbers (MM-<id>) that need this SKU, in the order given. */
  orders: string[];
};

const SIZE_ORDER = [
  "XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL",
  "2T", "3T", "4T", "5T", "0–3M", "3–6M", "6–12M", "12–18M", "18–24M",
];

/** Splits "Heather Gray / M" into color and size (the size is after the LAST " / "). */
export function splitVariantLabel(label: string): { color: string; size: string } {
  const index = label.lastIndexOf(" / ");
  if (index === -1) return { color: label.trim(), size: "" };
  return { color: label.slice(0, index).trim(), size: label.slice(index + 3).trim() };
}

function sizeRank(size: string): number {
  const rank = SIZE_ORDER.indexOf(size.trim().toUpperCase());
  return rank === -1 ? SIZE_ORDER.length : rank;
}

const text = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });

/**
 * Aggregates the items of the given orders by SKU. Canceled orders are skipped.
 * Sorted by product, then color, then size (S, M, L, XL order; unknown sizes last).
 */
export function buildPickList(orders: PrintableOrder[]): PickListRow[] {
  const bySku = new Map<string, PickListRow>();
  for (const order of orders) {
    if (order.fulfillmentStatus === "canceled") continue;
    for (const item of order.items) {
      let row = bySku.get(item.sku);
      if (!row) {
        const { color, size } = splitVariantLabel(item.variantLabel);
        row = { sku: item.sku, productName: item.productName, color, size, quantity: 0, orders: [] };
        bySku.set(item.sku, row);
      }
      row.quantity += item.quantity;
      const number = orderNumber(order);
      if (!row.orders.includes(number)) row.orders.push(number);
    }
  }
  return [...bySku.values()].sort(
    (a, b) =>
      text(a.productName, b.productName) ||
      text(a.color, b.color) ||
      sizeRank(a.size) - sizeRank(b.size) ||
      text(a.size, b.size) ||
      text(a.sku, b.sku),
  );
}
