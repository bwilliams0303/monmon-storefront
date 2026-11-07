import { z } from "zod";
import { parseDollarsToCents } from "@/lib/admin/catalog/parse";

/** The store runs on Mountain time: "expires on Dec 31" means the end of Dec 31 there. */
export const STORE_TIME_ZONE = "America/Denver";

function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const local = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

/** "2026-12-31" -> the instant 23:59:59 on that calendar day in `timeZone`; null if not a real date. */
export function endOfDayIn(date: string, timeZone = STORE_TIME_ZONE): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const wall = Date.UTC(y, m - 1, d, 23, 59, 59);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  // The offset depends on the instant, so look it up for the first guess and once more to settle DST.
  const first = wall - zoneOffsetMs(new Date(wall), timeZone);
  return new Date(wall - zoneOffsetMs(new Date(first), timeZone));
}

export type DiscountInput = {
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  expiresAt: Date | null;
  maxRedemptions: number | null;
};

/** Customers type these in at checkout, so keep them simple: letters and numbers. */
const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{3,20}$/, "Use 3 to 20 letters and numbers, with no spaces (for example SPRING10).");

/** Reads the "how much?" answer: a whole percent, or dollars (as cents). Adds a field error if it isn't one. */
function parseDiscountValue(kind: "percent" | "amount", value: string, ctx: z.RefinementCtx) {
  let percentOff: number | null = null;
  let amountOffCents: number | null = null;
  if (kind === "percent") {
    if (!/^\d{1,3}$/.test(value) || Number(value) < 1 || Number(value) > 100) {
      ctx.addIssue({ code: "custom", path: ["value"], message: "Enter a whole percent from 1 to 100." });
    } else {
      percentOff = Number(value);
    }
  } else {
    amountOffCents = parseDollarsToCents(value);
    if (amountOffCents === null) {
      ctx.addIssue({ code: "custom", path: ["value"], message: "Enter a dollar amount like 5.00." });
    }
  }
  return { percentOff, amountOffCents };
}

export const discountFormSchema = z
  .object({
    code: codeSchema,
    kind: z.enum(["percent", "amount"], { error: "Choose percent off or dollars off." }),
    value: z.string().trim(),
    expires: z.string().trim(),
    maxRedemptions: z.string().trim(),
  })
  .transform((form, ctx): DiscountInput => {
    const { percentOff, amountOffCents } = parseDiscountValue(form.kind, form.value, ctx);

    let expiresAt: Date | null = null;
    if (form.expires) {
      expiresAt = endOfDayIn(form.expires);
      if (!expiresAt) {
        ctx.addIssue({ code: "custom", path: ["expires"], message: "Choose a real date." });
      } else if (expiresAt.getTime() <= Date.now()) {
        ctx.addIssue({ code: "custom", path: ["expires"], message: "Choose a date that hasn't passed yet." });
      }
    }

    let maxRedemptions: number | null = null;
    if (form.maxRedemptions) {
      if (!/^\d{1,7}$/.test(form.maxRedemptions) || Number(form.maxRedemptions) < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["maxRedemptions"],
          message: "Enter a whole number, 1 or more (or leave it blank for no limit).",
        });
      } else {
        maxRedemptions = Number(form.maxRedemptions);
      }
    }

    return { code: form.code, percentOff, amountOffCents, expiresAt, maxRedemptions };
  });

export const THANK_YOU_MIN_DAYS = 7;
export const THANK_YOU_MAX_DAYS = 365;

export type OfferInput = {
  enabled: boolean;
  percentOff: number | null;
  amountOffCents: number | null;
  validDays: number;
};

/** The thank-you offer form: on/off, percent or dollars, and how many days each code lasts. */
export const offerFormSchema = z
  .object({
    enabled: z.preprocess((value) => value === "on" || value === "true", z.boolean()),
    kind: z.enum(["percent", "amount"], { error: "Choose percent off or dollars off." }),
    value: z.string().trim(),
    validDays: z.string().trim(),
  })
  .transform((form, ctx): OfferInput => {
    const { percentOff, amountOffCents } = parseDiscountValue(form.kind, form.value, ctx);
    let validDays = 0;
    if (
      !/^\d{1,3}$/.test(form.validDays) ||
      Number(form.validDays) < THANK_YOU_MIN_DAYS ||
      Number(form.validDays) > THANK_YOU_MAX_DAYS
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["validDays"],
        message: `Enter a whole number of days from ${THANK_YOU_MIN_DAYS} to ${THANK_YOU_MAX_DAYS}.`,
      });
    } else {
      validDays = Number(form.validDays);
    }
    return { enabled: form.enabled, percentOff, amountOffCents, validDays };
  });

/** The one-time codes search box and page number from the address bar. Anything odd falls back to the defaults. */
export const oneTimeListQuerySchema = z.object({
  q: z.string().trim().max(60).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
