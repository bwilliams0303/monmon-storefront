"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { DISCOUNT_CODE_MAX_LENGTH } from "@/lib/discounts/code";
import { validateDiscountCode } from "@/lib/discounts/validate";
import { currentCustomerId } from "@/lib/discounts/viewer";
import { consumeRateLimit, waitText } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";
import { DISCOUNT_APPLY_CUSTOMER_LIMIT, DISCOUNT_APPLY_IP_LIMIT } from "@/lib/rate-limit/limits";
import { clearDiscountCode, writeDiscountCode } from "./store";

export type DiscountFormState = {
  error: string | null;
  /** True when the code needs a signed-in customer, so the form can offer a Sign in link. */
  signIn?: boolean;
  /** What was typed, so a typo can be fixed instead of retyped. */
  code?: string;
};

const formSchema = z.object({
  code: z.string("Enter a code.").trim().min(1, "Enter a code."),
});

/**
 * The cart's Apply button. Every attempt (also a wrong one) counts against a per-IP limit, and
 * against a per-customer limit when signed in, so codes can't be guessed in bulk. Nothing about
 * the code is trusted from the browser: the code is looked up and checked here, and checked again
 * when checkout starts. The cookie only remembers the code text.
 */
export async function applyDiscountAction(
  _previous: DiscountFormState,
  formData: FormData,
): Promise<DiscountFormState> {
  const parsed = formSchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const typed = parsed.data.code.slice(0, DISCOUNT_CODE_MAX_LENGTH);

  const db = getDb();
  const ip = await getClientIp();
  const tooMany = (retryAfterSeconds: number): DiscountFormState => ({
    error: `Too many tries. Please wait ${waitText(retryAfterSeconds)} and try again.`,
    code: typed,
  });
  const ipLimit = await consumeRateLimit(db, `discount:${ip}`, DISCOUNT_APPLY_IP_LIMIT);
  if (!ipLimit.allowed) return tooMany(ipLimit.retryAfterSeconds);

  const customerId = await currentCustomerId(db);
  if (customerId !== null) {
    const customerLimit = await consumeRateLimit(
      db,
      `discount-customer:${customerId}`,
      DISCOUNT_APPLY_CUSTOMER_LIMIT,
    );
    if (!customerLimit.allowed) return tooMany(customerLimit.retryAfterSeconds);
  }

  const check = await validateDiscountCode(db, parsed.data.code, { customerId });
  if (!check.ok) return { error: check.message, signIn: check.reason === "sign_in", code: typed };

  await writeDiscountCode(check.discount.code);
  refresh();
  return { error: null };
}

/** The cart's Remove button for the applied code. */
export async function removeDiscountAction(): Promise<void> {
  await clearDiscountCode();
  refresh();
}
