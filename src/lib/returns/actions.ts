"use server";

import { revalidatePath } from "next/cache";
import type { AdminActionState } from "@/lib/admin/orders/actions";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { getStripe } from "@/lib/stripe";
import { parseReturnForm, returnIdSchema } from "./schemas";
import { finishReturn, recordReturn, resendReturnEmail, type ReturnResult } from "./service";

const done = (message: string): AdminActionState => ({ error: null, message });
const failed = (error: string): AdminActionState => ({ error, message: null });
const toState = (result: ReturnResult) => (result.ok ? done(result.message) : failed(result.error));

function deps() {
  return { db: getDb(), stripe: getStripe(), sendEmail };
}

function refresh() {
  revalidatePath("/admin/orders/[id]", "page");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/discounts");
  revalidatePath("/admin");
}

/** The Record a return form on the admin order page. */
export async function recordReturnAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const session = await requireAdmin();
  const parsed = parseReturnForm(formData);
  if (!parsed.ok) return failed(parsed.error);

  const result = await recordReturn(parsed.data, session.email, deps());
  refresh();
  return toState(result);
}

/** "Try again" on a return that was saved but not finished. */
export async function finishReturnAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = returnIdSchema.safeParse({ returnId: formData.get("returnId") ?? undefined });
  if (!parsed.success) return failed("That return could not be found.");

  const result = await finishReturn(parsed.data.returnId, deps());
  refresh();
  return toState(result);
}

/** "Resend email" on a finished return. */
export async function resendReturnEmailAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = returnIdSchema.safeParse({ returnId: formData.get("returnId") ?? undefined });
  if (!parsed.success) return failed("That return could not be found.");

  const result = await resendReturnEmail(parsed.data.returnId, { db: getDb(), sendEmail });
  refresh();
  return toState(result);
}
