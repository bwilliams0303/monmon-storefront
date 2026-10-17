import { z } from "zod";
import { RETURN_REASONS, RETURN_RESOLUTIONS, isOurMistake } from "./reasons";

/** The most different items one return may list (an order can never have this many lines). */
const MAX_RETURN_LINES = 50;

const id = z.coerce.number().int().positive().max(2_147_483_647);
const checkbox = z.preprocess((value) => value === "on" || value === "true", z.boolean());

export const returnFormSchema = z
  .object({
    orderId: id,
    /** Made when the form is shown, so a double submit is recognised as the same return. */
    requestId: z.uuid(),
    reason: z.enum(RETURN_REASONS, { error: "Pick why the items are coming back." }),
    resolution: z.enum(RETURN_RESOLUTIONS, { error: "Pick store credit or a refund to the card." }),
    unworn: checkbox,
    restock: checkbox,
    refundShipping: checkbox,
    note: z.preprocess(
      (value) => (typeof value === "string" ? value : ""),
      z.string().trim().max(500, "Keep the note under 500 characters."),
    ),
    items: z
      .array(z.object({ orderItemId: id, quantity: z.number().int().min(1).max(1000) }))
      .min(1, "Choose at least one item to return.")
      .max(MAX_RETURN_LINES),
  })
  .superRefine((value, ctx) => {
    if (value.reason === "changed_mind" && !value.unworn) {
      ctx.addIssue({
        code: "custom",
        path: ["unworn"],
        message: "Tick the box to confirm the items are unworn, unwashed and still have their tags.",
      });
    }
    if (value.resolution === "card_refund" && !isOurMistake(value.reason)) {
      ctx.addIssue({
        code: "custom",
        path: ["resolution"],
        message: "A refund to the card is only for our own mistakes (damaged or wrong item). Use store credit.",
      });
    }
  })
  .transform((value) => ({
    ...value,
    // Paying back the postage only makes sense on a card refund.
    refundShipping: value.resolution === "card_refund" && value.refundShipping,
    note: value.note || null,
  }));

export type ReturnFormInput = z.output<typeof returnFormSchema>;

export type ParsedReturnForm = { ok: true; data: ReturnFormInput } | { ok: false; error: string };

/** Reads the admin's Record a return form. The quantities come in as qty_<order item id> fields; zero or blank means "not returning". */
export function parseReturnForm(formData: FormData): ParsedReturnForm {
  const items: { orderItemId: number; quantity: number }[] = [];
  for (const [key, raw] of formData.entries()) {
    const match = /^qty_(\d{1,10})$/.exec(key);
    if (!match || typeof raw !== "string" || raw.trim() === "") continue;
    const quantity = Number(raw);
    if (!Number.isInteger(quantity) || quantity < 0) {
      return { ok: false, error: "Item quantities must be whole numbers." };
    }
    if (quantity > 0) items.push({ orderItemId: Number(match[1]), quantity });
  }

  const parsed = returnFormSchema.safeParse({
    orderId: formData.get("orderId") ?? undefined,
    requestId: formData.get("requestId") ?? undefined,
    reason: formData.get("reason") ?? undefined,
    resolution: formData.get("resolution") ?? undefined,
    unworn: formData.get("unworn") ?? undefined,
    restock: formData.get("restock") ?? undefined,
    refundShipping: formData.get("refundShipping") ?? undefined,
    note: formData.get("note") ?? undefined,
    items,
  });
  if (!parsed.success) {
    // Show the most useful message first: the items, then the first problem found.
    const issues = parsed.error.issues;
    const message = issues.find((i) => i.path[0] === "items")?.message ?? issues[0]?.message;
    return { ok: false, error: message ?? "Check the form and try again." };
  }
  return { ok: true, data: parsed.data };
}

/** Finishing, resending the email for, or looking up one return. */
export const returnIdSchema = z.object({ returnId: id });

/** The Email a prepaid return label button. */
export const returnLabelFormSchema = z.object({ orderId: id, requestId: z.uuid() });

export type ParsedReturnLabelForm =
  | { ok: true; data: { orderId: number; requestId: string; items?: { orderItemId: number; quantity: number }[] } }
  | { ok: false; error: string };

/**
 * Reads the prepaid return label form. Like the return form, what is coming back arrives as
 * qty_<order item id> fields; zero or blank means "not returning". A form with no qty fields at
 * all means the whole order, and a form whose quantities are all zero is an error (nothing to ship back).
 */
export function parseReturnLabelForm(formData: FormData): ParsedReturnLabelForm {
  const items: { orderItemId: number; quantity: number }[] = [];
  let sawQuantityField = false;
  for (const [key, raw] of formData.entries()) {
    const match = /^qty_(\d{1,10})$/.exec(key);
    if (!match || typeof raw !== "string") continue;
    sawQuantityField = true;
    if (raw.trim() === "") continue;
    const quantity = Number(raw);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000) {
      return { ok: false, error: "Item quantities must be whole numbers." };
    }
    if (quantity > 0) items.push({ orderItemId: Number(match[1]), quantity });
  }
  if (sawQuantityField && items.length === 0) {
    return { ok: false, error: "Choose at least one item that is coming back." };
  }
  if (items.length > MAX_RETURN_LINES) return { ok: false, error: "That is too many items." };

  const parsed = returnLabelFormSchema.safeParse({
    orderId: formData.get("orderId") ?? undefined,
    requestId: formData.get("requestId") ?? undefined,
  });
  if (!parsed.success) return { ok: false, error: "That order could not be found." };
  return { ok: true, data: { ...parsed.data, ...(sawQuantityField ? { items } : {}) } };
}
