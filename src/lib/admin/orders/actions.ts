"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, orders } from "@/lib/db";
import { fail, ok, type ActionState } from "@/lib/forms/action-state";
import { guard } from "@/lib/forms/guard";
import { sendEmail } from "@/lib/email";
import { setFulfillmentStatus } from "@/lib/orders/fulfillment";
import { setOrderPackage, type OrderResult } from "@/lib/orders/package";
import { buyLabel, resendShippedEmail, type LabelResult } from "@/lib/shipping/buy-label";
import { getShippo } from "@/lib/shipping/shippo";
import { buyOneLabel, resolveAttention } from "./bulk";
import {
  createPackage,
  deletePackage,
  setDefaultPackage,
  updatePackage,
} from "./packages";
import {
  bulkPackageSchema,
  bulkResolveSchema,
  bulkStatusSchema,
  buyLabelSchema,
  buyOneLabelSchema,
  firstIssue,
  orderIdSchema,
  packageIdSchema,
  packageSchema,
  setFulfillmentFormSchema,
  setOrderPackageSchema,
} from "./schemas";

/** An unexpected failure on an order form becomes a reported, friendly message, not an error page. */
const GUARD = { label: "Admin order action failed" };

const field = (formData: FormData, name: string) => formData.get(name) ?? undefined;

function refreshOrder(orderId: number) {
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
}

export async function buyLabelAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = buyLabelSchema.safeParse({
    orderId: field(formData, "orderId"),
    packageId: field(formData, "packageId") || undefined,
  });
  if (!parsed.success) return fail("That order could not be found.");

  return guard(async () => {
    const result = await buyLabel(parsed.data.orderId, parsed.data.packageId ?? null, {
      db: getDb(),
      shippo: getShippo(),
      sendEmail,
    });
    refreshOrder(parsed.data.orderId);
    return result.ok ? ok(result.message) : fail(result.error);
  }, GUARD);
}

/** Saves the package chosen for one order (empty = use the default preset). */
export async function setOrderPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = setOrderPackageSchema.safeParse({
    orderId: field(formData, "orderId"),
    packageId: field(formData, "packageId") ?? "",
  });
  if (!parsed.success) return fail("That package could not be found.");

  return guard(async () => {
    const [result] = await setOrderPackage(getDb(), [parsed.data.orderId], parsed.data.packageId);
    refreshOrder(parsed.data.orderId);
    return result.ok ? ok("Package saved.") : fail(result.error);
  }, GUARD);
}

/** What the bulk actions return: a message for the whole request, or one result per order. */
export type BulkActionResult = { error: string } | { error: null; results: OrderResult[] };

function refreshList() {
  revalidatePath("/admin/orders");
  revalidatePath("/admin/orders/[id]", "page");
  revalidatePath("/admin");
}

/** Sets (or, with `packageId: null`, resets to default) the package on up to 100 orders. */
export async function bulkSetPackageAction(
  orderIds: number[],
  packageId: number | null,
): Promise<BulkActionResult> {
  await requireAdmin();
  const parsed = bulkPackageSchema.safeParse({ orderIds, packageId });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const results = await setOrderPackage(getDb(), parsed.data.orderIds, parsed.data.packageId);
  refreshList();
  return { error: null, results };
}

/**
 * Moves up to 100 orders to Unfulfilled, On hold or "Shipped (no label)". The rules
 * live in `canTransitionFulfillment`; this never buys postage or emails customers.
 */
export async function bulkSetFulfillmentAction(
  orderIds: number[],
  to: "unfulfilled" | "on_hold" | "shipped",
): Promise<BulkActionResult> {
  await requireAdmin();
  const parsed = bulkStatusSchema.safeParse({ orderIds, to });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const results = await setFulfillmentStatus(getDb(), parsed.data.orderIds, parsed.data.to);
  refreshList();
  return { error: null, results };
}

export async function bulkResolveAttentionAction(orderIds: number[]): Promise<BulkActionResult> {
  await requireAdmin();
  const parsed = bulkResolveSchema.safeParse({ orderIds });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const results = await resolveAttention(getDb(), parsed.data.orderIds);
  refreshList();
  return { error: null, results };
}

/**
 * One label purchase per request, so no request runs long enough to time out. The
 * bulk "Buy shipping labels" dialog calls this once per order and refreshes the list
 * itself when it is done (no revalidation here, so each response stays small).
 */
export async function buyLabelForOrderAction(orderId: number): Promise<LabelResult> {
  await requireAdmin();
  const parsed = buyOneLabelSchema.safeParse({ orderId });
  if (!parsed.success) return { ok: false, error: "That order could not be found." };
  return buyOneLabel(parsed.data.orderId, { db: getDb(), shippo: getShippo(), sendEmail });
}

/** The status control on the order page: On hold, Shipped without a label, or back to Unfulfilled. */
export async function setFulfillmentStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = setFulfillmentFormSchema.safeParse({
    orderId: field(formData, "orderId"),
    to: field(formData, "to"),
  });
  if (!parsed.success) return fail("That status could not be set.");

  return guard(async () => {
    const [result] = await setFulfillmentStatus(getDb(), [parsed.data.orderId], parsed.data.to);
    refreshOrder(parsed.data.orderId);
    return result.ok ? ok("Status changed.") : fail(result.error);
  }, GUARD);
}

export async function resendShippedEmailAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = orderIdSchema.safeParse({ orderId: field(formData, "orderId") });
  if (!parsed.success) return fail("That order could not be found.");

  return guard(async () => {
    const result = await resendShippedEmail(parsed.data.orderId, { db: getDb(), sendEmail });
    refreshOrder(parsed.data.orderId);
    return result.ok ? ok(result.message) : fail(result.error);
  }, GUARD);
}

/** Clears the needs-attention flag. The reason stays on the order as a record. */
export async function resolveAttentionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = orderIdSchema.safeParse({ orderId: field(formData, "orderId") });
  if (!parsed.success) return fail("That order could not be found.");

  return guard(async () => {
    await getDb()
      .update(orders)
      .set({ needsAttention: false })
      .where(eq(orders.id, parsed.data.orderId));
    refreshOrder(parsed.data.orderId);
    return ok("Marked as resolved.");
  }, GUARD);
}

function revalidatePackages() {
  revalidatePath("/admin/packages");
  revalidatePath("/admin/orders/[id]", "page");
}

/** Creates a preset, or updates one when the form carries a `packageId`. */
export async function savePackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = packageSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstIssue(parsed.error));

  return guard(async () => {
    const rawId = formData.get("packageId");
    if (rawId) {
      const id = packageIdSchema.safeParse({ packageId: rawId });
      if (!id.success) return fail("That package could not be found.");
      const found = await updatePackage(getDb(), id.data.packageId, parsed.data);
      if (!found) return fail("That package no longer exists.");
      revalidatePackages();
      return ok("Saved.");
    }

    await createPackage(getDb(), parsed.data);
    revalidatePackages();
    return ok("Package added.");
  }, GUARD);
}

export async function setDefaultPackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = packageIdSchema.safeParse({ packageId: field(formData, "packageId") });
  if (!parsed.success) return fail("That package could not be found.");

  return guard(async () => {
    const found = await setDefaultPackage(getDb(), parsed.data.packageId);
    revalidatePackages();
    return found ? ok("Default package changed.") : fail("That package no longer exists.");
  }, GUARD);
}

export async function deletePackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = packageIdSchema.safeParse({ packageId: field(formData, "packageId") });
  if (!parsed.success) return fail("That package could not be found.");

  return guard(async () => {
    await deletePackage(getDb(), parsed.data.packageId);
    revalidatePackages();
    return ok("Package deleted.");
  }, GUARD);
}
