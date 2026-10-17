// Pure helpers and Zod schemas for the admin forms (no server-only imports, so tests can use them).
import { z } from "zod";
import { DEFAULT_STRIPE_TAX_CODE } from "@/lib/db/schema";
import { slugify } from "./slug";

export { slugify };

/** What every admin server action returns to its form. */
export type ActionState = {
  status: "idle" | "success" | "error";
  message: string;
  /** Field name -> message, shown next to the field. */
  fieldErrors?: Record<string, string>;
};

export const IDLE: ActionState = { status: "idle", message: "" };

export const ok = (message: string): ActionState => ({ status: "success", message });

export const fail = (
  message: string,
  fieldErrors?: Record<string, string>,
): ActionState => ({ status: "error", message, fieldErrors });

const MAX_PRICE_CENTS = 10_000_000; // $100,000

/**
 * "28", "28.5", "$28.00", "1,234.50" -> cents. Null when it is not a price
 * (empty, negative, letters, more than 2 decimals, zero, or absurdly large).
 */
export function parseDollarsToCents(input: string): number | null {
  const text = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [dollars, cents = ""] = text.split(".");
  const total = Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
  if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_PRICE_CENTS) return null;
  return total;
}

/** 2800 -> "28.00", for filling a price input. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

const MAX_STOCK = 1_000_000;

/** Whole units on hand: "12" -> 12. Null for blanks, decimals, negatives or huge numbers. */
export function parseStock(input: string): number | null {
  const text = input.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n <= MAX_STOCK ? n : null;
}

/** The heaviest one folded unit may weigh, in ounces. */
export const MAX_VARIANT_WEIGHT_OZ = 400;

/**
 * Ounces for one folded unit: "14", "6.5", "6.25 oz". Null for blanks, zero, negatives, letters,
 * more than 2 decimals or more than 400 oz. (Weights are stored with 2 decimals.)
 */
export function parseWeightOz(input: string): number | null {
  const text = input.trim().replace(/\s*oz\.?$/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const ounces = Number(text);
  return ounces >= 0.1 && ounces <= MAX_VARIANT_WEIGHT_OZ ? ounces : null;
}

/** The longest any side of one folded unit may be, in inches. */
export const MAX_FOLDED_SIDE_IN = 60;

/** Inches for one side of a folded unit: "11", "1.5", "9 in". Same rules as `parseWeightOz`, from 0.1 to 60. */
export function parseInches(input: string): number | null {
  const text = input.trim().replace(/\s*(in|inch|inches|")\.?$/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const inches = Number(text);
  return inches >= 0.1 && inches <= MAX_FOLDED_SIDE_IN ? inches : null;
}

/** Moves the item at `index` one step up (-1) or down (+1); returns a new array. */
export function moveItem<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  const next = [...list];
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// ---- Zod schemas for FormData (all input is untrusted) ----

const text = (label: string, max: number) =>
  z
    .string({ error: `Enter ${label}.` })
    .trim()
    .min(1, `Enter ${label}.`)
    .max(max, `That is too long (${max} characters at most).`);

export const idSchema = z.coerce.number().int().positive();

export const productSchema = z.object({
  name: text("a product name", 200),
  /** Blank means "make one from the name". */
  slug: z.string().trim().toLowerCase().max(80, "The web address is too long."),
  description: z.string().trim().max(5000, "The description is too long."),
  status: z.enum(["draft", "active", "archived"], { error: "Choose a status." }),
  stripeTaxCode: z
    .string()
    .trim()
    .regex(/^txcd_\d{8}$/, "A tax code looks like txcd_30011000.")
    .default(DEFAULT_STRIPE_TAX_CODE),
  collectionIds: z.array(idSchema).max(200),
});

export const collectionSchema = z.object({
  name: text("a collection name", 120),
  slug: z.string().trim().toLowerCase().max(80, "The web address is too long."),
  description: z.string().trim().max(2000, "The description is too long."),
});

const foldedSide = (label: string) =>
  z.string().transform((value, ctx) => {
    const inches = parseInches(value);
    if (inches === null) {
      ctx.addIssue({
        code: "custom",
        message: `Enter the folded ${label} in inches, like 11 or 1.5 (up to ${MAX_FOLDED_SIDE_IN}).`,
      });
      return z.NEVER;
    }
    return inches;
  });

export const variantSchema = z.object({
  size: text("a size", 40),
  color: text("a color", 40),
  sku: z
    .string()
    .trim()
    .min(1, "Enter a SKU (your own code for this item).")
    .max(60, "The SKU is too long.")
    .regex(
      /^[A-Za-z0-9._-]+$/,
      "A SKU can only use letters, numbers, dots, dashes and underscores.",
    ),
  price: z.string().transform((value, ctx) => {
    const cents = parseDollarsToCents(value);
    if (cents === null) {
      ctx.addIssue({ code: "custom", message: "Enter a price like 28.00." });
      return z.NEVER;
    }
    return cents;
  }),
  stock: z.string().transform((value, ctx) => {
    const units = parseStock(value);
    if (units === null) {
      ctx.addIssue({ code: "custom", message: "Enter a whole number, 0 or more." });
      return z.NEVER;
    }
    return units;
  }),
  /** Required: it is how an order's shipping weight is worked out. */
  weight: z.string().transform((value, ctx) => {
    const ounces = parseWeightOz(value);
    if (ounces === null) {
      ctx.addIssue({
        code: "custom",
        message: `Enter the weight in ounces, like 14 or 6.5 (up to ${MAX_VARIANT_WEIGHT_OZ}).`,
      });
      return z.NEVER;
    }
    return ounces;
  }),
  /** Required, like the weight: the folded size decides which package an order goes in. */
  length: foldedSide("length"),
  width: foldedSide("width"),
  height: foldedSide("height"),
  position: z.coerce.number().int().min(0).max(1000).catch(0),
  /**
   * On-hand stock when the page was loaded. If the admin left the field alone we don't
   * overwrite it, so a sale that happened since can't be undone by saving a price change.
   */
  stockWas: z
    .string()
    .optional()
    .transform((v) => (v !== undefined && /^\d+$/.test(v.trim()) ? Number(v) : undefined)),
});

export const imageDetailsSchema = z.object({
  alt: z.string().trim().max(300, "The description is too long."),
  /** "" = all colors. */
  color: z.string().trim().max(40),
});

/** Turns Zod issues into `{ field: message }` (first message per field) and a headline. */
export function zodFailure(error: z.ZodError): ActionState {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= issue.message;
  }
  return fail("Please fix the highlighted fields.", fieldErrors);
}

/** FormData -> plain object of strings (last value wins; files are ignored). */
export function formStrings(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}
