import { z } from "zod";

const id = z.coerce.number().int().positive();

export const orderIdSchema = z.object({ orderId: id });

/**
 * `packageId` may be absent: the label then uses the order's saved package (or the
 * recommended one), and finishing a label that was already bought needs none.
 */
export const buyLabelSchema = z.object({ orderId: id, packageId: id.optional() });

/** Saves a package on one order. An empty `packageId` means "use the recommended package". */
export const setOrderPackageSchema = z.object({
  orderId: id,
  packageId: z.preprocess((value) => (value === "" ? null : value), id.nullable()),
});

const dimension = z.coerce
  .number({ error: "Enter a number" })
  .positive("Must be more than 0")
  .max(200, "Must be 200 or less");

const ounces = (max: number, maxMessage: string) =>
  z.coerce
    .number({ error: "Enter a number" })
    .min(0.1, "Must be at least 0.1 oz")
    .max(max, maxMessage);

/** A blank or missing field means "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (value === undefined || (typeof value === "string" && value.trim() === "") ? null : value),
    schema.nullable(),
  );

export const packageSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60, "Keep the name under 60 characters"),
  lengthIn: dimension,
  widthIn: dimension,
  heightIn: dimension,
  // What the empty box or mailer weighs. 150 lb is the carrier maximum.
  weightOz: ounces(2400, "Must be 2400 oz (150 lb) or less"),
  // What the items inside may weigh. Blank: never recommended, but can still be picked by hand.
  maxContentsOz: optional(ounces(2400, "Must be 2400 oz (150 lb) or less")),
});

export const packageIdSchema = z.object({ packageId: id });

/** The most orders one bulk action or print request may touch. */
export const MAX_BULK_ORDERS = 100;

/** 1 to 100 distinct-or-not positive whole numbers. Strings and other junk are rejected, not coerced. */
export const orderIdsSchema = z
  .array(z.number().int().positive(), { error: "Select at least one order." })
  .min(1, "Select at least one order.")
  .max(MAX_BULK_ORDERS, `Select ${MAX_BULK_ORDERS} orders or fewer at a time.`);

/** Bulk package change; `packageId: null` means "use the recommended package". */
export const bulkPackageSchema = z.object({
  orderIds: orderIdsSchema,
  packageId: z.number().int().positive().nullable(),
});

/** Statuses an admin may set by hand. Canceled is not offered: it follows a full refund. */
export const BULK_FULFILLMENT_STATUSES = ["unfulfilled", "on_hold", "shipped"] as const;
export const bulkStatusSchema = z.object({
  orderIds: orderIdsSchema,
  to: z.enum(BULK_FULFILLMENT_STATUSES),
});

export const bulkResolveSchema = z.object({ orderIds: orderIdsSchema });

/** One label purchase per request (the buy dialog loops over orders on the client). */
export const buyOneLabelSchema = z.object({ orderId: z.number().int().positive() });

/**
 * The scale weight form on the order page. Blank clears it. Decimals are fine ("41.5").
 * 150 lb is the carrier maximum.
 */
export const actualWeightSchema = z.object({
  orderId: id,
  weightOz: optional(ounces(2400, "Must be 2400 oz (150 lb) or less")),
});

/** Single-order status change from the detail page form. */
export const setFulfillmentFormSchema = z.object({
  orderId: id,
  to: z.enum(BULK_FULFILLMENT_STATUSES),
});

export const ORDER_FILTERS = [
  "attention",
  "to-ship",
  "on-hold",
  "shipped",
  "refunded",
  "all",
] as const;
export type OrderFilter = (typeof ORDER_FILTERS)[number];

export const orderListQuerySchema = z.object({
  filter: z.enum(ORDER_FILTERS).catch("all"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

/** First error message of a failed parse, for showing in a form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form and try again.";
}
