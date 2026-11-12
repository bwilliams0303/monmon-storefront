"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { fail, ok, type ActionState } from "@/lib/forms/action-state";
import { guard } from "@/lib/forms/guard";
import { sendEmail } from "@/lib/email";
import { getShippo } from "@/lib/shipping/shippo";
import { getStripe } from "@/lib/stripe";
import { emailReturnLabel, finishReturnLabel, resendReturnLabelEmail } from "@/lib/returns/label";
import { parseReturnForm, returnIdSchema, returnLabelFormSchema } from "@/lib/returns/schemas";
import { finishReturn, recordReturn, resendReturnEmail, type ReturnResult } from "@/lib/returns/service";

const toState = (result: ReturnResult) => (result.ok ? ok(result.message) : fail(result.error));

/** An unexpected failure on a returns form becomes a reported, friendly message, not an error page. */
const GUARD = { label: "Admin returns action failed" };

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
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();
  const parsed = parseReturnForm(formData);
  if (!parsed.ok) return fail(parsed.error);

  return guard(async () => {
    const result = await recordReturn(parsed.data, session.email, deps());
    refresh();
    return toState(result);
  }, GUARD);
}

/** "Try again" on a return that was saved but not finished. */
export async function finishReturnAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = returnIdSchema.safeParse({ returnId: formData.get("returnId") ?? undefined });
  if (!parsed.success) return fail("That return could not be found.");

  return guard(async () => {
    const result = await finishReturn(parsed.data.returnId, deps());
    refresh();
    return toState(result);
  }, GUARD);
}

/** "Resend email" on a finished return. */
export async function resendReturnEmailAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = returnIdSchema.safeParse({ returnId: formData.get("returnId") ?? undefined });
  if (!parsed.success) return fail("That return could not be found.");

  return guard(async () => {
    const result = await resendReturnEmail(parsed.data.returnId, { db: getDb(), sendEmail });
    refresh();
    return toState(result);
  }, GUARD);
}

const labelDeps = () => ({ db: getDb(), shippo: getShippo(), sendEmail });

/** "Email a prepaid return label": buys a Shippo return label and emails it. */
export async function emailReturnLabelAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireAdmin();
  const parsed = returnLabelFormSchema.safeParse({
    orderId: formData.get("orderId") ?? undefined,
    requestId: formData.get("requestId") ?? undefined,
  });
  if (!parsed.success) return fail("That order could not be found.");

  return guard(async () => {
    const result = await emailReturnLabel(parsed.data, session.email, labelDeps());
    refresh();
    return result.ok ? ok(result.message) : fail(result.error);
  }, GUARD);
}

/** "Try again" on a return label that was saved but not finished. */
export async function finishReturnLabelAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = returnIdSchema.safeParse({ returnId: formData.get("labelId") ?? undefined });
  if (!parsed.success) return fail("That label could not be found.");

  return guard(async () => {
    const result = await finishReturnLabel(parsed.data.returnId, labelDeps());
    refresh();
    return result.ok ? ok(result.message) : fail(result.error);
  }, GUARD);
}

/** "Resend email" on a return label. */
export async function resendReturnLabelEmailAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = returnIdSchema.safeParse({ returnId: formData.get("labelId") ?? undefined });
  if (!parsed.success) return fail("That label could not be found.");

  return guard(async () => {
    const result = await resendReturnLabelEmail(parsed.data.returnId, { db: getDb(), sendEmail });
    refresh();
    return result.ok ? ok(result.message) : fail(result.error);
  }, GUARD);
}
