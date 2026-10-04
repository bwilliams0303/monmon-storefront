import { z } from "zod";

const id = z.coerce.number().int().positive();

export const orderIdSchema = z.object({ orderId: id });

/** `packageId` may be absent when finishing a label that was already bought. */
export const buyLabelSchema = z.object({ orderId: id, packageId: id.optional() });

const dimension = z.coerce
  .number({ error: "Enter a number" })
  .positive("Must be more than 0")
  .max(200, "Must be 200 or less");

export const packageSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60, "Keep the name under 60 characters"),
  lengthIn: dimension,
  widthIn: dimension,
  heightIn: dimension,
  // 150 lb is the carrier maximum.
  weightOz: z.coerce
    .number({ error: "Enter a number" })
    .positive("Must be more than 0")
    .max(2400, "Must be 2400 oz (150 lb) or less"),
  isDefault: z.preprocess((value) => value === "on" || value === "true", z.boolean()),
});

export const packageIdSchema = z.object({ packageId: id });

export const ORDER_FILTERS = ["attention", "to-ship", "shipped", "refunded", "all"] as const;
export type OrderFilter = (typeof ORDER_FILTERS)[number];

export const orderListQuerySchema = z.object({
  filter: z.enum(ORDER_FILTERS).catch("all"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

/** First error message of a failed parse, for showing in a form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form and try again.";
}
