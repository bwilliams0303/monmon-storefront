import { desc } from "drizzle-orm";
import { orders, type Db, type Order } from "@/lib/db";
import { getOrderView, type OrderView } from "@/lib/orders/view";
import { siteUrl } from "@/lib/site";
import type { EmailMessage } from "./index";
import { cancelDeadline } from "@/lib/orders/cancel-window";
import {
  orderApologyEmail,
  orderCanceledEmail,
  orderConfirmationEmail,
  orderShippedEmail,
  passwordResetCodeEmail,
  passwordResetGoogleEmail,
} from "./templates";

// For the admin email preview page only: emails are just logged outside production, so this
// is how the owner sees what customers get. Nothing here is ever sent.

/** Built-in example, used when the database has no orders yet. */
function sampleOrderView(): OrderView {
  const now = new Date();
  const order: Order = {
    id: 1001,
    stripeCheckoutSessionId: "cs_test_sample",
    stripePaymentIntentId: null,
    viewToken: "00000000-0000-4000-8000-000000000000",
    customerId: null,
    email: "customer@example.com",
    customerName: "Sample Customer",
    paymentStatus: "paid",
    fulfillmentStatus: "unfulfilled",
    packagePresetId: null,
    needsAttention: false,
    attentionReason: null,
    subtotalCents: 12800,
    discountCents: 1000,
    discountCodeId: null,
    discountCode: "SAMPLE10",
    shippingCents: 0,
    taxCents: 950,
    totalCents: 12750,
    currency: "usd",
    shippingAddress: {
      name: "Sample Customer",
      line1: "123 Main St",
      line2: "Apt 4",
      city: "Salt Lake City",
      state: "UT",
      postalCode: "84101",
      country: "US",
      phone: null,
    },
    shippingRateName: "Free standard shipping",
    shippingService: "standard",
    trackingNumber: null,
    trackingUrl: null,
    labelUrl: null,
    shippoTransactionId: null,
    labelCarrier: null,
    labelService: null,
    labelCostCents: null,
    labelClaimedAt: null,
    shippedEmailSentAt: null,
    confirmationEmailSentAt: null,
    stripeRefundId: null,
    cancelClaimedAt: null,
    canceledAt: null,
    cancelRefundId: null,
    cancelEmailSentAt: null,
    storeCreditReturnCodeId: null,
    shippedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const image = { url: `${siteUrl()}/brand/lemon-mark.png`, alt: "Sample product" };
  return {
    order,
    items: [
      {
        id: 1,
        orderId: order.id,
        variantId: null,
        productName: "Matching family pajama set",
        variantLabel: "Lemon / Adult M",
        sku: "SAMPLE-1",
        unitPriceCents: 6400,
        quantity: 2,
        discountApplies: true,
        image,
      },
    ],
  };
}

/** The newest order (latest created, highest id on a tie) with its items, or null when there are none. */
export async function newestOrderView(db: Db): Promise<OrderView | null> {
  const [newest] = await db
    .select({ id: orders.id })
    .from(orders)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(1);
  return newest ? getOrderView(db, newest.id) : null;
}

export type EmailPreview = { id: string; name: string; email: EmailMessage };

/**
 * One preview per template. Uses the newest real order when there is one (`view`), else the
 * built-in sample. The shipped preview gets a made-up tracking number when the order has none.
 */
export function buildEmailPreviews(view: OrderView | null): {
  previews: EmailPreview[];
  source: "order" | "sample";
} {
  const { order, items } = view ?? sampleOrderView();
  const shipped: Order = order.trackingNumber
    ? order
    : {
        ...order,
        trackingNumber: "9400100000000000000000",
        trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000",
        labelCarrier: order.labelCarrier ?? "USPS",
      };

  // A made-up thank-you code, so the owner sees the block that real orders get.
  const activatesAt = cancelDeadline(order.createdAt);
  const thankYouCode = {
    code: "THANKS7K2M9XQA",
    percentOff: 10,
    amountOffCents: null,
    activatesAt,
    expiresAt: new Date(activatesAt.getTime() + 60 * 24 * 60 * 60 * 1000),
  };

  return {
    source: view ? "order" : "sample",
    previews: [
      {
        id: "confirmation",
        name: "Order confirmation",
        email: orderConfirmationEmail({ order, items, thankYouCode }),
      },
      { id: "canceled", name: "Order canceled by the customer", email: orderCanceledEmail({ order, items }) },
      { id: "shipped", name: "Order shipped", email: orderShippedEmail({ order: shipped, items }) },
      { id: "apology", name: "Sold out, order refunded", email: orderApologyEmail({ order, items }) },
      {
        id: "password-reset",
        name: "Password reset code",
        email: passwordResetCodeEmail({ to: order.email, code: "12345678", expiresInMinutes: 15 }),
      },
      {
        id: "password-reset-google",
        name: "Password reset (Google account)",
        email: passwordResetGoogleEmail({ to: order.email }),
      },
    ],
  };
}
