import {
  FULFILLMENT_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type FulfillmentStatus,
  type PaymentStatus,
} from "@/lib/orders/status";

const pill = "inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium";

const PAYMENT_STYLES: Record<PaymentStatus, string> = {
  paid: "bg-green-100 text-green-900",
  partially_refunded: "bg-amber-100 text-amber-900",
  refunded: "bg-red-100 text-red-900",
};

const FULFILLMENT_STYLES: Record<FulfillmentStatus, string> = {
  unfulfilled: "bg-amber-100 text-amber-900",
  on_hold: "bg-violet-100 text-violet-900",
  shipped: "bg-green-100 text-green-900",
  canceled: "bg-neutral-200 text-neutral-900",
};

export function PaymentPill({ status }: { status: PaymentStatus }) {
  return <span className={`${pill} ${PAYMENT_STYLES[status]}`}>{PAYMENT_STATUS_LABELS[status]}</span>;
}

export function FulfillmentPill({ status }: { status: FulfillmentStatus }) {
  return (
    <span className={`${pill} ${FULFILLMENT_STYLES[status]}`}>{FULFILLMENT_STATUS_LABELS[status]}</span>
  );
}
