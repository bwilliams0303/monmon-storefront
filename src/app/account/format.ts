import { customerStatusLabel, type OrderStatusFields } from "@/lib/orders/status";

export { formatOrderDate } from "@/lib/orders/display";

/** Customer-facing status, for example "Paid, Shipped". */
export function orderStatusLabel(order: Pick<OrderStatusFields, "paymentStatus" | "fulfillmentStatus">): string {
  return customerStatusLabel(order);
}
