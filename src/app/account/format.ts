import type { Order } from "@/lib/db/schema";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/Denver",
});

export function formatOrderDate(date: Date): string {
  return dateFormat.format(date);
}

const STATUS_LABELS: Record<Order["status"], string> = {
  paid: "Paid",
  shipped: "Shipped",
  refunded: "Refunded",
  partially_refunded: "Partially refunded",
  canceled: "Canceled",
};

export function orderStatusLabel(status: Order["status"]): string {
  return STATUS_LABELS[status];
}
