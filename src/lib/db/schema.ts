import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { FULFILLMENT_STATUSES, PAYMENT_STATUSES } from "../orders/status.ts";
import { RETURN_REASONS, RETURN_RESOLUTIONS } from "../returns/reasons.ts";
import type { ShippingService } from "../shipping/service.ts";

/**
 * Stripe product tax code for clothing ("Clothing and footwear - General").
 * TODO: confirm against the Stripe Tax code list before going live:
 * https://docs.stripe.com/tax/tax-categories
 */
export const DEFAULT_STRIPE_TAX_CODE = "txcd_30011000";

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const productStatus = pgEnum("product_status", [
  "draft",
  "active",
  "archived",
]);

// Values live in lib/orders/status.ts so client code can import them without the schema.
export const paymentStatus = pgEnum("payment_status", PAYMENT_STATUSES);
export const fulfillmentStatus = pgEnum("fulfillment_status", FULFILLMENT_STATUSES);

/**
 * promo: shared code an admin made. thank_you / store_credit: one-time codes the store issues for an order.
 * welcome: the one-time code a new account gets by email; it works only for the account it was issued to.
 */
export const DISCOUNT_KINDS = ["promo", "thank_you", "store_credit", "welcome"] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];
export const discountKind = pgEnum("discount_kind", DISCOUNT_KINDS);

export const returnReason = pgEnum("return_reason", RETURN_REASONS);
export const returnResolution = pgEnum("return_resolution", RETURN_RESOLUTIONS);

export const reviewStatus = pgEnum("review_status", [
  "pending",
  "approved",
  "rejected",
]);

export const stockHoldStatus = pgEnum("stock_hold_status", [
  "active",
  "converted",
  "released",
]);

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  status: productStatus("status").notNull().default("draft"),
  stripeTaxCode: text("stripe_tax_code").notNull().default(DEFAULT_STRIPE_TAX_CODE),
  /** The owner's hand order for Shop All "Featured" and the home page (smallest first; new products go first). */
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const variants = pgTable(
  "variants",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull().unique(),
    size: text("size").notNull(),
    color: text("color").notNull(),
    /** What is charged. */
    priceCents: integer("price_cents").notNull(),
    /** The "original price" shown crossed out. Set means the variant is on sale; null means full price. */
    compareAtCents: integer("compare_at_cents"),
    /** On-hand units not yet sold. Holds are tracked separately in stock_holds. */
    stock: integer("stock").notNull().default(0),
    position: integer("position").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    index("variants_product_id_idx").on(t.productId),
    check("variants_stock_nonnegative", sql`${t.stock} >= 0`),
    check("variants_price_nonnegative", sql`${t.priceCents} >= 0`),
    check(
      "variants_compare_at_above_price",
      sql`${t.compareAtCents} is null or ${t.compareAtCents} > ${t.priceCents}`,
    ),
  ],
).enableRLS();

export const images = pgTable(
  "images",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Set for color-specific images; null means the image applies to the whole product. */
    variantId: integer("variant_id").references(() => variants.id, {
      onDelete: "set null",
    }),
    alt: text("alt").notNull().default(""),
    url400: text("url_400").notNull(),
    url800: text("url_800").notNull(),
    url1600: text("url_1600").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    position: integer("position").notNull().default(0),
    /**
     * Set when this gallery item is a video: the web-ready, silent MP4 on the images CDN. The
     * url_400/800/1600 columns then hold the video's cover picture, so everything that shows a
     * product photo (cards, cart, emails) shows the cover without knowing about videos.
     */
    videoUrl: text("video_url"),
  },
  (t) => [
    index("images_product_id_idx").on(t.productId),
    index("images_variant_id_idx").on(t.variantId),
  ],
).enableRLS();

/** Where an uploaded product video is on its way to becoming an `images` row (src/lib/videos). */
export const VIDEO_UPLOAD_STATUSES = ["uploading", "processing", "failed"] as const;
export const videoUploadStatus = pgEnum("video_upload_status", VIDEO_UPLOAD_STATUSES);

/**
 * A product video that is not in the gallery yet. The admin's browser uploads the original file
 * straight to S3 ("uploading"), AWS converts it ("processing"), then the finished video becomes an
 * `images` row and this row is deleted. A "failed" row stays until an admin removes it.
 */
export const videoUploads = pgTable(
  "video_uploads",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** The color the video shows, like images.variant_id; null means the whole product. */
    variantId: integer("variant_id").references(() => variants.id, { onDelete: "set null" }),
    alt: text("alt").notNull().default(""),
    /** The admin's file name, shown in the admin list only. */
    fileName: text("file_name").notNull(),
    /** S3 key of the original upload (under uploads/videos/). */
    sourceKey: text("source_key").notNull(),
    status: videoUploadStatus("status").notNull().default("uploading"),
    /** The conversion job's id once it has started. */
    jobId: text("job_id"),
    /** Plain-language reason shown to the admin when status is "failed". */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("video_uploads_product_id_idx").on(t.productId)],
).enableRLS();

/**
 * What a collection is for. A print is a fabric pattern (Alpine Deer), a cut is who it is made for
 * (Men, Baby; the fixed list in src/lib/catalog/shop.ts), and anything else is a plain group
 * (Essentials, New Arrivals).
 */
export const COLLECTION_KINDS = ["print", "cut", "other"] as const;
export type CollectionKind = (typeof COLLECTION_KINDS)[number];
export const collectionKind = pgEnum("collection_kind", COLLECTION_KINDS);

export const collections = pgTable("collections", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  kind: collectionKind("kind").notNull().default("other"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  createdAt: createdAt(),
}).enableRLS();

export const productCollections = pgTable(
  "product_collections",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    collectionId: integer("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.collectionId] }),
    index("product_collections_collection_id_idx").on(t.collectionId),
  ],
).enableRLS();

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    cognitoSub: text("cognito_sub").notNull().unique(),
    email: text("email").notNull(),
    name: text("name"),
    createdAt: createdAt(),
  },
  (t) => [index("customers_email_idx").on(t.email)],
).enableRLS();

export type ShippingAddress = {
  name?: string;
  line1?: string;
  line2?: string | null;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  phone?: string | null;
};

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    /** Orders are created only from checkout.session.completed; this makes that idempotent. */
    stripeCheckoutSessionId: text("stripe_checkout_session_id").notNull().unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    /** Secret in the private order link (/orders/<token>) emailed to the customer. */
    viewToken: uuid("view_token").notNull().unique().defaultRandom(),
    /** Null for guest orders. */
    customerId: integer("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    email: text("email").notNull(),
    /** Customer name from Stripe (customer_details.name, else the shipping name). Null if unknown. */
    customerName: text("customer_name"),
    /** Set only by the Stripe webhook; admins never edit it. */
    paymentStatus: paymentStatus("payment_status").notNull().default("paid"),
    fulfillmentStatus: fulfillmentStatus("fulfillment_status").notNull().default("unfulfilled"),
    /** The package chosen for this order. Null means "use the default preset". */
    packagePresetId: integer("package_preset_id").references(() => packagePresets.id, {
      onDelete: "set null",
    }),
    needsAttention: boolean("needs_attention").notNull().default(false),
    attentionReason: text("attention_reason"),
    /** Our row for the discount code used (null when none, or if the row was removed). */
    discountCodeId: integer("discount_code_id").references((): AnyPgColumn => discountCodes.id, {
      onDelete: "set null",
    }),
    /** The code the customer used, kept even if its row goes away. */
    discountCode: text("discount_code"),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    shippingCents: integer("shipping_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    shippingAddress: jsonb("shipping_address").$type<ShippingAddress>(),
    shippingRateName: text("shipping_rate_name"),
    /** Which shipping service the customer paid for; decides which Shippo rate the label uses. */
    shippingService: text("shipping_service").$type<ShippingService>().notNull().default("standard"),
    trackingNumber: text("tracking_number"),
    trackingUrl: text("tracking_url"),
    labelUrl: text("label_url"),
    /** Shippo label purchase. Unique so one transaction can never back two orders. */
    shippoTransactionId: text("shippo_transaction_id").unique(),
    labelCarrier: text("label_carrier"),
    labelService: text("label_service"),
    labelCostCents: integer("label_cost_cents"),
    /** Set while an admin's Buy label click is in flight; stops a second purchase. */
    labelClaimedAt: timestamp("label_claimed_at", { withTimezone: true }),
    shippedEmailSentAt: timestamp("shipped_email_sent_at", { withTimezone: true }),
    /** Set once the customer email (confirmation, or the apology on an oversold order) went out. */
    confirmationEmailSentAt: timestamp("confirmation_email_sent_at", {
      withTimezone: true,
    }),
    /** Stripe refund issued automatically for an oversold order. */
    stripeRefundId: text("stripe_refund_id"),
    /**
     * Set when the customer's cancel click wins the claim (see lib/orders/cancel.ts). From then on
     * no label can be bought. It stays set after the cancel completes.
     */
    cancelClaimedAt: timestamp("cancel_claimed_at", { withTimezone: true }),
    /** Set once a customer's cancel is complete: refunded, canceled and restocked. Null for every other order. */
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    /** Stripe refund made by the customer's cancel ("already_refunded" when the refund was made earlier). */
    cancelRefundId: text("cancel_refund_id"),
    cancelEmailSentAt: timestamp("cancel_email_sent_at", { withTimezone: true }),
    /**
     * The new store-credit code that gave back the credit this order spent, when the order was
     * fully refunded (customer cancel or oversold). Saved under a row lock, so at most one per order.
     */
    storeCreditReturnCodeId: integer("store_credit_return_code_id").references(
      (): AnyPgColumn => discountCodes.id,
      { onDelete: "set null" },
    ),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_customer_id_idx").on(t.customerId),
    index("orders_email_idx").on(t.email),
    index("orders_payment_status_idx").on(t.paymentStatus),
    index("orders_fulfillment_status_idx").on(t.fulfillmentStatus),
    index("orders_created_at_idx").on(t.createdAt),
    index("orders_discount_code_id_idx").on(t.discountCodeId),
    // "Has this customer already used this code?" (once-per-account promo codes). Not unique: a
    // flagged duplicate order must still be stored.
    index("orders_customer_discount_code_idx")
      .on(t.customerId, t.discountCodeId)
      .where(sql`${t.discountCodeId} IS NOT NULL`),
    index("orders_needs_attention_idx")
      .on(t.needsAttention)
      .where(sql`${t.needsAttention}`),
    check("orders_shipping_service_valid", sql`${t.shippingService} IN ('standard', 'express')`),
  ],
).enableRLS();

/** Box sizes an admin picks from when buying a label. At most one default. */
export const packagePresets = pgTable(
  "package_presets",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    lengthIn: numeric("length_in", { precision: 6, scale: 2, mode: "number" }).notNull(),
    widthIn: numeric("width_in", { precision: 6, scale: 2, mode: "number" }).notNull(),
    heightIn: numeric("height_in", { precision: 6, scale: 2, mode: "number" }).notNull(),
    weightOz: numeric("weight_oz", { precision: 7, scale: 2, mode: "number" }).notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("package_presets_single_default_idx")
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
    check(
      "package_presets_positive",
      sql`${t.lengthIn} > 0 AND ${t.widthIn} > 0 AND ${t.heightIn} > 0 AND ${t.weightOz} > 0`,
    ),
  ],
).enableRLS();

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    variantId: integer("variant_id").references(() => variants.id, {
      onDelete: "set null",
    }),
    // Snapshots so order history survives catalog edits and deletes.
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull(),
    sku: text("sku").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer("quantity").notNull(),
    /**
     * False for a sale item on an order whose discount code skipped sale items, so the order's
     * discount is shared only between the lines where this is true (src/lib/returns/amounts.ts).
     */
    discountApplies: boolean("discount_applies").notNull().default(true),
  },
  (t) => [
    index("order_items_order_id_idx").on(t.orderId),
    index("order_items_variant_id_idx").on(t.variantId),
    check("order_items_quantity_positive", sql`${t.quantity} > 0`),
  ],
).enableRLS();

export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    /** The order that proves a verified purchase. */
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    title: text("title").notNull().default(""),
    body: text("body").notNull().default(""),
    status: reviewStatus("status").notNull().default("pending"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("reviews_customer_product_unique").on(t.customerId, t.productId),
    index("reviews_product_status_idx").on(t.productId, t.status),
    check("reviews_rating_range", sql`${t.rating} BETWEEN 1 AND 5`),
  ],
).enableRLS();

/** Mirror of Stripe promotion codes for the admin UI; Stripe is the source of truth. */
export const discountCodes = pgTable(
  "discount_codes",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    stripePromotionCodeId: text("stripe_promotion_code_id"),
    stripeCouponId: text("stripe_coupon_id"),
    percentOff: integer("percent_off"),
    amountOffCents: integer("amount_off_cents"),
    active: boolean("active").notNull().default(true),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    maxRedemptions: integer("max_redemptions"),
    kind: discountKind("kind").notNull().default("promo"),
    /** The order a one-time code was issued for. */
    sourceOrderId: integer("source_order_id").references((): AnyPgColumn => orders.id, {
      onDelete: "set null",
    }),
    /** The customer a `welcome` code belongs to: only their signed-in account can use it. */
    issuedToCustomerId: integer("issued_to_customer_id").references((): AnyPgColumn => customers.id, {
      onDelete: "set null",
    }),
    /** When a waiting code should switch on. Null means it is active from the start. */
    activatesAt: timestamp("activates_at", { withTimezone: true }),
    /** Why a code was switched off by the store (shown to admins), e.g. "Order canceled". */
    deactivatedReason: text("deactivated_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("discount_codes_stripe_promotion_code_id_idx").on(t.stripePromotionCodeId),
    uniqueIndex("discount_codes_one_thank_you_per_order_idx")
      .on(t.sourceOrderId)
      .where(sql`${t.kind} = 'thank_you'`),
    index("discount_codes_due_idx")
      .on(t.activatesAt)
      .where(sql`${t.active} = false AND ${t.deactivatedReason} IS NULL`),
    check(
      "discount_codes_exactly_one_discount",
      sql`(${t.percentOff} IS NOT NULL) <> (${t.amountOffCents} IS NOT NULL)`,
    ),
    check(
      "discount_codes_percent_range",
      sql`${t.percentOff} IS NULL OR ${t.percentOff} BETWEEN 1 AND 100`,
    ),
    check(
      "discount_codes_amount_positive",
      sql`${t.amountOffCents} IS NULL OR ${t.amountOffCents} > 0`,
    ),
  ],
).enableRLS();

/**
 * The thank-you code offered in every order confirmation email. A single row (id is
 * always 1). Exactly one of percent / amount; `stripeCouponId` is the coupon the next
 * codes will use (null until the first code is issued, and again after the offer changes).
 */
export const thankYouOffer = pgTable(
  "thank_you_offer",
  {
    id: integer("id").primaryKey().default(1),
    enabled: boolean("enabled").notNull().default(true),
    percentOff: integer("percent_off"),
    amountOffCents: integer("amount_off_cents"),
    validDays: integer("valid_days").notNull().default(60),
    stripeCouponId: text("stripe_coupon_id"),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("thank_you_offer_single_row", sql`${t.id} = 1`),
    check(
      "thank_you_offer_exactly_one_discount",
      sql`(${t.percentOff} IS NOT NULL) <> (${t.amountOffCents} IS NOT NULL)`,
    ),
    check("thank_you_offer_percent_range", sql`${t.percentOff} IS NULL OR ${t.percentOff} BETWEEN 1 AND 100`),
    check("thank_you_offer_amount_positive", sql`${t.amountOffCents} IS NULL OR ${t.amountOffCents} > 0`),
    check("thank_you_offer_valid_days_range", sql`${t.validDays} BETWEEN 1 AND 3650`),
  ],
).enableRLS();

/**
 * A return recorded by an admin: items back from the customer, paid back as store credit (a code in
 * `discountCodeId`) or as a partial refund to the card (`stripeRefundId`). The row is claimed first,
 * and the money step runs after, so `completedAt` is null while a return is only half done.
 */
export const returns = pgTable(
  "returns",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** Made when the admin's form is shown; a double submit of the same form lands on the same row. */
    requestId: uuid("request_id").notNull().unique(),
    /** Random per return and used in Stripe's idempotency key (database ids repeat across databases; Stripe's sandbox is shared). */
    refundKey: uuid("refund_key").notNull().unique().defaultRandom(),
    adminEmail: text("admin_email").notNull(),
    reason: returnReason("reason").notNull(),
    resolution: returnResolution("resolution").notNull(),
    /** Price of the items, their discount share (positive), their tax, the shipping paid back (before tax), and the total. */
    itemCents: integer("item_cents").notNull(),
    discountCents: integer("discount_cents").notNull(),
    taxCents: integer("tax_cents").notNull(),
    shippingCents: integer("shipping_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    note: text("note"),
    /** The admin asked for the items to go back in stock; `restocked` says it has happened. */
    restock: boolean("restock").notNull(),
    restocked: boolean("restocked").notNull().default(false),
    discountCodeId: integer("discount_code_id").references((): AnyPgColumn => discountCodes.id, {
      onDelete: "set null",
    }),
    stripeRefundId: text("stripe_refund_id"),
    /** Set while a request is finishing this return; stops a second request doing the money step too. */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("returns_order_id_idx").on(t.orderId),
    index("returns_discount_code_id_idx").on(t.discountCodeId),
    check(
      "returns_amounts_nonnegative",
      sql`${t.itemCents} >= 0 AND ${t.discountCents} >= 0 AND ${t.taxCents} >= 0 AND ${t.shippingCents} >= 0 AND ${t.totalCents} >= 0`,
    ),
    check(
      "returns_one_payout",
      sql`NOT (${t.discountCodeId} IS NOT NULL AND ${t.stripeRefundId} IS NOT NULL)`,
    ),
  ],
).enableRLS();

/** The items of a return. Each order item appears once per return. */
export const returnItems = pgTable(
  "return_items",
  {
    id: serial("id").primaryKey(),
    returnId: integer("return_id")
      .notNull()
      .references(() => returns.id, { onDelete: "cascade" }),
    orderItemId: integer("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    uniqueIndex("return_items_return_item_idx").on(t.returnId, t.orderItemId),
    index("return_items_order_item_id_idx").on(t.orderItemId),
    check("return_items_quantity_positive", sql`${t.quantity} > 0`),
  ],
).enableRLS();

/**
 * A prepaid Shippo return label bought for an order, for any return the owner has approved (the
 * shop always pays). The label is bought before the return is recorded, so it hangs off the order.
 */
export const returnLabels = pgTable(
  "return_labels",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** Made when the admin's button is shown; a double click lands on the same row. */
    requestId: uuid("request_id").notNull().unique(),
    adminEmail: text("admin_email").notNull(),
    /** Set while a request is buying the label. */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    /** Unique so one Shippo purchase can never back two rows. */
    shippoTransactionId: text("shippo_transaction_id").unique(),
    carrier: text("carrier"),
    service: text("service"),
    costCents: integer("cost_cents"),
    trackingNumber: text("tracking_number"),
    trackingUrl: text("tracking_url"),
    labelUrl: text("label_url"),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("return_labels_order_id_idx").on(t.orderId)],
).enableRLS();

/**
 * One row per order that used a store-credit code worth more than Stripe could take off (the code
 * is capped at the order's items), claimed before the new code is made so repeated webhooks issue
 * one. `discountCodeId` is the new code for the unused rest; `emailedAt` says the customer was told.
 */
export const creditLeftovers = pgTable("credit_leftovers", {
  orderId: integer("order_id")
    .primaryKey()
    .references(() => orders.id, { onDelete: "cascade" }),
  discountCodeId: integer("discount_code_id").references((): AnyPgColumn => discountCodes.id, {
    onDelete: "set null",
  }),
  emailedAt: timestamp("emailed_at", { withTimezone: true }),
  createdAt: createdAt(),
}).enableRLS();

export const stockHolds = pgTable(
  "stock_holds",
  {
    id: serial("id").primaryKey(),
    /**
     * Nullable: holds are created when Checkout is clicked, before the Stripe
     * session exists, then stamped with the session id.
     */
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    variantId: integer("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    status: stockHoldStatus("status").notNull().default("active"),
    /**
     * HMAC of the client IP that started the checkout (never the raw address). Nullable: holds made
     * before this column existed, or by older code, have none. Used to cap how much one client can
     * hold at once (see reserveStock).
     */
    clientKeyHash: text("client_key_hash"),
    /**
     * The discount code this checkout reserved (set on ONE hold of the checkout, never all of them).
     * It lives and dies with the hold: released or expired holds give the use back, and creating the
     * order copies it onto the order. Nullable: no code, or holds made before this column existed.
     */
    discountCodeId: integer("discount_code_id").references((): AnyPgColumn => discountCodes.id, {
      onDelete: "set null",
    }),
    /**
     * What one reservation is unique on: "<code id>:<customer id>" for a once-per-account promo code,
     * "<code id>" for a code that works once in total. See reserveStock.
     */
    discountReservationKey: text("discount_reservation_key"),
    createdAt: createdAt(),
  },
  (t) => [
    // Backstop for "only one live checkout may hold this once-only use" (reserveStock checks first).
    uniqueIndex("stock_holds_discount_reservation_idx")
      .on(t.discountReservationKey)
      .where(sql`${t.discountReservationKey} IS NOT NULL AND ${t.status} = 'active'`),
    // Supports: available = stock - sum(quantity) where status = 'active' and expires_at > now()
    index("stock_holds_availability_idx").on(t.variantId, t.status, t.expiresAt),
    index("stock_holds_session_idx").on(t.stripeCheckoutSessionId),
    index("stock_holds_client_idx").on(t.clientKeyHash, t.status, t.expiresAt),
    check("stock_holds_quantity_positive", sql`${t.quantity} > 0`),
  ],
).enableRLS();

/**
 * One row per password-reset email we sent (see src/lib/auth/password-reset). Only an HMAC of
 * the code is stored. A row with a blank hash is a "sign in with Google instead" notice: it can
 * never match a code, but it counts toward the per-email rate limit.
 */
export const passwordResetCodes = pgTable(
  "password_reset_codes",
  {
    id: serial("id").primaryKey(),
    /** Lowercased. */
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("password_reset_codes_email_created_idx").on(t.email, t.createdAt)],
).enableRLS();

/**
 * One row per allowed attempt, for the DB-backed rate limiter (src/lib/rate-limit). `key` is an
 * HMAC of "<bucket>:<identity>", never a raw IP or email. Old rows are deleted opportunistically.
 */
export const rateLimitHits = pgTable(
  "rate_limit_hits",
  {
    key: text("key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("rate_limit_hits_key_created_idx").on(t.key, t.createdAt)],
).enableRLS();

/**
 * "Join the list" sign-ups. Addresses are stored lowercased and trimmed; the unique index makes a repeat
 * sign-up a no-op. Only collected here: marketing email must go through a separate service, not SES.
 */
export const newsletterSignups = pgTable("newsletter_signups", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  /** The page path the form was on (for example "/"), or null. */
  source: text("source"),
  createdAt: createdAt(),
}).enableRLS();

/**
 * Newsletter requests that Klaviyo did not accept yet (src/lib/newsletter/outbox.ts). Klaviyo holds the
 * list; this table is only a retry queue. A row is deleted as soon as Klaviyo accepts it.
 */
export const klaviyoOutbox = pgTable(
  "klaviyo_outbox",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    action: text("action", { enum: ["subscribe", "unsubscribe"] }).notNull(),
    /** The consent source sent to Klaviyo, for example "Website footer". */
    source: text("source").notNull(),
    attempts: integer("attempts").notNull().default(0),
    /** A short status such as "HTTP 503". Never contains the address. */
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("klaviyo_outbox_due_idx").on(t.nextAttemptAt)],
).enableRLS();

export type Product = typeof products.$inferSelect;
export type Variant = typeof variants.$inferSelect;
export type Image = typeof images.$inferSelect;
export type Collection = typeof collections.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type PackagePreset = typeof packagePresets.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type DiscountCode = typeof discountCodes.$inferSelect;
export type Return = typeof returns.$inferSelect;
export type ReturnLabel = typeof returnLabels.$inferSelect;
export type ThankYouOffer = typeof thankYouOffer.$inferSelect;

/**
 * One row per email address that has ever been offered the welcome code, so deleting an account and
 * signing up again with the same address earns nothing more. `emailHash` is an HMAC of the
 * normalised address (src/lib/welcome/normalize.ts), never the address itself. Rows are never
 * deleted with the customer. `discountCodeId` stays null until the code exists, which marks the
 * claim as unfinished so the next sign-in retries it.
 */
export const welcomeOfferClaims = pgTable("welcome_offer_claims", {
  id: serial("id").primaryKey(),
  emailHash: text("email_hash").notNull().unique(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  discountCodeId: integer("discount_code_id").references((): AnyPgColumn => discountCodes.id, {
    onDelete: "set null",
  }),
}).enableRLS();

/**
 * Mon Mon's newest Instagram posts, copied into our own storage once a day
 * (src/lib/social/instagram-sync.ts). The homepage shows the non-hidden ones. `hidden` is the admin's
 * switch and survives every sync; a row is deleted when its post leaves the newest 12.
 */
export const socialPosts = pgTable("social_posts", {
  id: serial("id").primaryKey(),
  igMediaId: text("ig_media_id").notNull().unique(),
  permalink: text("permalink").notNull(),
  mediaType: text("media_type").notNull(),
  url400: text("url_400").notNull(),
  url800: text("url_800").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
  hidden: boolean("hidden").notNull().default(false),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/**
 * The one row (id 1) that holds the current long-lived Instagram token, encrypted with AES-256-GCM
 * (src/lib/social/crypto.ts; stored as base64 of iv + tag + ciphertext). `seedHash` is the SHA-256 of
 * the INSTAGRAM_ACCESS_TOKEN secret last adopted, so a newly set secret replaces the stored token and
 * an unchanged one does not undo a refresh. `lastError` is short text and never contains the token.
 */
export const instagramAuth = pgTable("instagram_auth", {
  id: integer("id").primaryKey().default(1),
  tokenEncrypted: text("token_encrypted").notNull(),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull(),
  seedHash: text("seed_hash"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
}).enableRLS();
