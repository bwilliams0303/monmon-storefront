// Helpers for the order tests (not imported by app code).
import { vi } from "vitest";
import type { OrdersStripe } from "./finalize";

export type FakeLine = {
  variantId: number;
  quantity: number;
  unitPriceCents?: number;
  name?: string;
  label?: string;
  /** Checkout marks a sale item's product with onSale: "1". */
  onSale?: boolean;
  /** Checkout marks the free bandana's $0 line with freeBandana: "1" and a note in the description. */
  freeBandana?: boolean;
};

export type FakeSessionOptions = {
  id: string;
  lines: FakeLine[];
  paid?: boolean;
  email?: string;
  holdIds?: number[];
  /** Raw `customerId` metadata, as checkout stores it for a signed-in shopper. */
  customerId?: string;
  /** Raw `discountCodeId` metadata, set when checkout used a one-off coupon (a cart with sale items and a code). */
  discountCodeId?: string;
  /** The `stage` metadata checkout stamps on every session; defaults to development. */
  stage?: string;
};

/** A Checkout Session and its expanded line items, shaped like Stripe's responses. */
export function fakeCheckoutSession(options: FakeSessionOptions) {
  const lines = options.lines.map((line) => ({
    quantity: line.quantity,
    price: {
      unit_amount: line.unitPriceCents ?? 2500,
      product: {
        name: line.name ?? "Test Tee",
        description: line.freeBandana
          ? `${line.label ?? "Black / M"} (free with two sets)`
          : (line.label ?? "Black / M"),
        metadata: {
          variantId: String(line.variantId),
          ...(line.onSale ? { onSale: "1" } : {}),
          ...(line.freeBandana ? { freeBandana: "1" } : {}),
        },
      },
    },
  }));
  const subtotal = lines.reduce((sum, l) => sum + l.price.unit_amount * l.quantity, 0);
  const session = {
    id: options.id,
    payment_status: options.paid === false ? "unpaid" : "paid",
    status: "complete",
    currency: "usd",
    metadata: {
      holdIds: (options.holdIds ?? []).join(","),
      stage: options.stage ?? "development",
      ...(options.customerId !== undefined ? { customerId: options.customerId } : {}),
      ...(options.discountCodeId !== undefined ? { discountCodeId: options.discountCodeId } : {}),
    },
    payment_intent: `pi_test_${options.id}`,
    amount_subtotal: subtotal,
    amount_total: subtotal - 300 + 800 + 250,
    total_details: { amount_discount: 300, amount_tax: 250, amount_shipping: 800 },
    shipping_cost: {
      amount_subtotal: 800,
      shipping_rate: { display_name: "Standard shipping" },
    },
    customer_email: null,
    customer_details: {
      email: options.email ?? "buyer@example.com",
      name: "Pat Buyer",
      phone: "+18015550100",
      address: { line1: "1 Billing St", country: "US", postal_code: "84057" },
    },
    collected_information: {
      shipping_details: {
        name: "Pat Shipping",
        address: {
          line1: "123 Main St",
          line2: "Apt 4",
          city: "Orem",
          state: "UT",
          postal_code: "84057",
          country: "US",
        },
      },
    },
  };
  return { session, lines };
}

/** A fake Stripe client that serves the given sessions and records refunds. */
export function fakeOrdersStripe(
  sessions: ReturnType<typeof fakeCheckoutSession>[],
  options: { refundError?: Error } = {},
) {
  const byId = new Map(sessions.map((s) => [s.session.id, s]));
  const retrieve = vi.fn(async (id: string) => byId.get(id)!.session);
  const listLineItems = vi.fn(async (id: string) => ({
    data: byId.get(id)!.lines,
    has_more: false,
  }));
  const refundCreate = vi.fn(async (params: unknown, requestOptions: unknown) => {
    void params;
    void requestOptions;
    if (options.refundError) throw options.refundError;
    return { id: "re_test_1" };
  });
  const stripe = {
    checkout: { sessions: { retrieve, listLineItems } },
    refunds: { create: refundCreate },
  } as unknown as OrdersStripe;
  return { stripe, retrieve, listLineItems, refundCreate };
}
