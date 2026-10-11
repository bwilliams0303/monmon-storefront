import { z } from "zod";
import { parseDollarsToCents } from "@/lib/admin/catalog/parse";

/** The store is in Orem, Utah: "expires on Dec 31" means the end of Dec 31 there. */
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

export const discountFormSchema = z
  .object({
    code: codeSchema,
    kind: z.enum(["percent", "amount"], { error: "Choose percent off or dollars off." }),
    value: z.string().trim(),
    expires: z.string().trim(),
    maxRedemptions: z.string().trim(),
  })
  .transform((form, ctx): DiscountInput => {
    let percentOff: number | null = null;
    let amountOffCents: number | null = null;

    if (form.kind === "percent") {
      if (!/^\d{1,3}$/.test(form.value) || Number(form.value) < 1 || Number(form.value) > 100) {
        ctx.addIssue({ code: "custom", path: ["value"], message: "Enter a whole percent from 1 to 100." });
      } else {
        percentOff = Number(form.value);
      }
    } else {
      amountOffCents = parseDollarsToCents(form.value);
      if (amountOffCents === null) {
        ctx.addIssue({ code: "custom", path: ["value"], message: "Enter a dollar amount like 5.00." });
      }
    }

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
