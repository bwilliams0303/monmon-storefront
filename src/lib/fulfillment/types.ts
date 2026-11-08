import type { ShippingService } from "@/lib/shipping/service";
import type { FulfillmentStatus } from "@/lib/orders/status";

export type PrintableItem = {
  productName: string;
  /** "Color / Size", as snapshotted on the order item. */
  variantLabel: string;
  sku: string;
  quantity: number;
};

/** The slice of an order the fulfilment PDFs need. */
export type PrintableOrder = {
  id: number;
  createdAt: Date;
  customerName: string | null;
  shippingAddress: {
    name?: string;
    line1?: string;
    line2?: string | null;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  } | null;
  shippingRateName: string | null;
  shippingService: ShippingService;
  fulfillmentStatus: FulfillmentStatus;
  labelUrl: string | null;
  items: PrintableItem[];
};
