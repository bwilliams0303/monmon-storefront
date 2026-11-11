import { z } from "zod";
import {
  FLAG_ON,
  LINE_METADATA,
  SESSION_METADATA,
  SHIPPING_RATE_METADATA,
} from "@/lib/checkout/stripe-metadata";
import { plainVariantLabel } from "@/lib/cart/free-bandana";
import { parseShippingService, type ShippingService } from "@/lib/shipping/service";
import type { ShippingAddress } from "@/lib/db/schema";
import type { AppStage } from "@/lib/stage";

/** What we need from the Stripe Checkout Session; anything else is ignored. */
const addressSchema = z.object({
  line1: z.string().nullish(),
  line2: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  postal_code: z.string().nullish(),
  country: z.string().nullish(),
});

const sessionSchema = z.object({
  id: z.string().min(1),
  payment_status: z.string(),
  currency: z.string().nullish(),
  metadata: z.record(z.string(), z.string()).nullish(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullable(),
  amount_subtotal: z.number().int().nullable(),
  amount_total: z.number().int().nullable(),
  total_details: z
    .object({
      amount_discount: z.number().int(),
      amount_tax: z.number().int(),
      amount_shipping: z.number().int().nullish(),
    })
    .nullable(),
  shipping_cost: z
    .object({
      amount_subtotal: z.number().int(),
      shipping_rate: z
        .union([
          z.string(),
          z.object({
            display_name: z.string().nullish(),
            metadata: z.record(z.string(), z.string()).nullish(),
          }),
        ])
        .nullish(),
    })
    .nullish(),
  customer_email: z.string().nullish(),
  customer_details: z
    .object({
      email: z.string().nullish(),
      name: z.string().nullish(),
      phone: z.string().nullish(),
      address: addressSchema.nullish(),
    })
    .nullable(),
  collected_information: z
    .object({
      shipping_details: z
        .object({ name: z.string().nullish(), address: addressSchema.nullish() })
        .nullish(),
    })
    .nullish(),
});

/** One expanded line item. The variant id comes from the product metadata we set at checkout. */
const lineItemSchema = z.object({
  quantity: z.number().int().positive(),
  price: z.object({
    unit_amount: z.number().int().nonnegative(),
    product: z.object({
      name: z.string(),
      description: z.string().nullish(),
      // onSale is set at checkout when the variant had an original price, freeBandana on the $0 line of
      // the free bandana (see session-params.ts).
      metadata: z.object({
        [LINE_METADATA.variantId]: z.string().regex(/^[1-9]\d*$/),
        [LINE_METADATA.onSale]: z.string().optional(),
        [LINE_METADATA.freeBandana]: z.string().optional(),
      }),
    }),
  }),
});

export type OrderDraftLine = {
  variantId: number;
  quantity: number;
  unitPriceCents: number;
  productName: string;
  variantLabel: string;
  /** False for a sale item on an order whose code skipped sale items; see order_items.discount_applies. */
  discountApplies: boolean;
};

/** Everything an order needs, taken from what Stripe actually charged. */
export type OrderDraft = {
  sessionId: string;
  /** From the session metadata set at checkout; null for guests or an invalid value. create.ts also checks it exists. */
  customerId: number | null;
  paymentIntentId: string | null;
  email: string;
  /** customer_details.name, else the shipping name; null when Stripe has neither. */
  customerName: string | null;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  shippingAddress: ShippingAddress | null;
  shippingRateName: string | null;
  /** From the shipping rate's metadata (set at checkout); standard when missing. */
  shippingService: ShippingService;
  lines: OrderDraftLine[];
};

/**
 * The promotion code a customer used at checkout, read leniently: this must never throw,
 * because a problem here may not stop the order from being recorded. `promotionCodeId` is
 * always the Stripe id; `code` is the text, known only when the session was fetched with
 * `discounts.promotion_code` expanded. Null when no promotion code was used.
 */
export function sessionPromotionCode(rawSession: unknown): { promotionCodeId: string; code: string | null } | null {
  try {
    const discounts = (rawSession as { discounts?: unknown }).discounts;
    if (!Array.isArray(discounts)) return null;
    for (const discount of discounts) {
      const promotion = (discount as { promotion_code?: unknown } | null)?.promotion_code;
      if (typeof promotion === "string" && promotion) return { promotionCodeId: promotion, code: null };
      if (promotion && typeof promotion === "object") {
        const { id, code } = promotion as { id?: unknown; code?: unknown };
        if (typeof id === "string" && id) {
          return { promotionCodeId: id, code: typeof code === "string" && code ? code : null };
        }
      }
    }
  } catch {
    // fall through: no code recorded
  }
  return null;
}

/**
 * The discount code of a session that used a one-off coupon instead of a promotion code (a cart with
 * sale items and a code that skips them; see session-params.ts). Our own code id is in the session
 * metadata, set by us when the session was created. Null for every other session.
 */
export function sessionOneOffCodeId(rawSession: unknown): number | null {
  try {
    const session = rawSession as { metadata?: Record<string, unknown> | null; discounts?: unknown };
    if (!Array.isArray(session.discounts) || session.discounts.length === 0) return null;
    return parseCustomerId(session.metadata?.[SESSION_METADATA.discountCodeId]); // a positive id, like the customer id
  } catch {
    return null;
  }
}

export type ParsedSession = { paid: boolean; sessionId: string; ours: boolean };

/**
 * Cheap first look at a session: its id, whether it is paid, and whether this
 * deployment created it. Every session we create carries holdIds and the stage in
 * its metadata. Development and staging share one Stripe sandbox, so each one's
 * webhook also receives the other's sessions; those must not become orders here.
 */
export function inspectSession(raw: unknown, stage: AppStage): ParsedSession {
  const session = sessionSchema.parse(raw);
  return {
    sessionId: session.id,
    paid: session.payment_status === "paid",
    ours: session.metadata?.[SESSION_METADATA.holdIds] !== undefined && session.metadata?.[SESSION_METADATA.stage] === stage,
  };
}

const customerIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .refine((n) => n <= 2_147_483_647);

/** A positive integer id, or null (guest checkout, or anything else that is not one). */
export function parseCustomerId(value: unknown): number | null {
  const parsed = customerIdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Throws (ZodError or Error) if the session or its line items are not in the shape we create. */
export function buildOrderDraft(rawSession: unknown, rawLineItems: readonly unknown[]): OrderDraft {
  const session = sessionSchema.parse(rawSession);
  // A code that skips sale items was applied as a one-off coupon; its sale lines were not discounted.
  const skippedSaleItems = sessionOneOffCodeId(rawSession) !== null;
  const lines = rawLineItems.map((raw) => {
    const item = lineItemSchema.parse(raw);
    return {
      variantId: Number(item.price.product.metadata[LINE_METADATA.variantId]),
      quantity: item.quantity,
      unitPriceCents: item.price.unit_amount,
      productName: item.price.product.name,
      // The free line's description carries a note for Stripe's page; the order keeps the plain label
      // (the pick list reads the size from it). The $0 price is what marks the line on the order.
      variantLabel: item.price.product.metadata[LINE_METADATA.freeBandana] === FLAG_ON
        ? plainVariantLabel(item.price.product.description ?? "")
        : (item.price.product.description ?? ""),
      discountApplies: !(skippedSaleItems && item.price.product.metadata[LINE_METADATA.onSale] === FLAG_ON),
    };
  });
  if (lines.length === 0) throw new Error(`Session ${session.id} has no line items`);

  const email = session.customer_details?.email ?? session.customer_email;
  if (!email) throw new Error(`Session ${session.id} has no customer email`);
  if (session.amount_total === null) {
    throw new Error(`Session ${session.id} has no total`);
  }

  const details = session.customer_details;
  const shipTo = session.collected_information?.shipping_details;
  const address = shipTo?.address ?? details?.address ?? null;
  const rate = session.shipping_cost?.shipping_rate;

  return {
    sessionId: session.id,
    customerId: parseCustomerId(session.metadata?.[SESSION_METADATA.customerId]),
    paymentIntentId:
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : (session.payment_intent?.id ?? null),
    email,
    customerName: details?.name?.trim() || shipTo?.name?.trim() || null,
    currency: session.currency ?? "usd",
    subtotalCents:
      session.amount_subtotal ??
      lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0),
    discountCents: session.total_details?.amount_discount ?? 0,
    shippingCents:
      session.shipping_cost?.amount_subtotal ?? session.total_details?.amount_shipping ?? 0,
    taxCents: session.total_details?.amount_tax ?? 0,
    totalCents: session.amount_total,
    shippingAddress: address
      ? {
          name: shipTo?.name ?? details?.name ?? undefined,
          line1: address.line1 ?? undefined,
          line2: address.line2 ?? null,
          city: address.city ?? undefined,
          state: address.state ?? undefined,
          postalCode: address.postal_code ?? undefined,
          country: address.country ?? undefined,
          phone: details?.phone ?? null,
        }
      : null,
    shippingRateName: typeof rate === "object" && rate !== null ? (rate.display_name ?? null) : null,
    shippingService: parseShippingService(typeof rate === "object" && rate !== null ? rate.metadata?.[SHIPPING_RATE_METADATA.service] : undefined),
    lines,
  };
}
