import { customerStatusLabel, type OrderStatusFields } from "@/lib/orders/status";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/Denver",
});

export function formatOrderDate(date: Date): string {
  return dateFormat.format(date);
}

/** Customer-facing status, for example "Paid, Shipped". */
export function orderStatusLabel(order: Pick<OrderStatusFields, "paymentStatus" | "fulfillmentStatus">): string {
  return customerStatusLabel(order);
}
