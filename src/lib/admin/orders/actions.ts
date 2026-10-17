"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, orders } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { setFulfillmentStatus } from "@/lib/orders/fulfillment";
import { setOrderActualWeight, setOrderPackage, type OrderResult } from "@/lib/orders/package";
import { buyLabel, resendShippedEmail, type LabelResult } from "@/lib/shipping/buy-label";
import { getShippo } from "@/lib/shipping/shippo";
import { buyOneLabel, resolveAttention } from "./bulk";
import { createPackage, deletePackage, updatePackage } from "./packages";
import {
  actualWeightSchema,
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

/** What every admin form gets back through useActionState. */
export type AdminActionState = { error: string | null; message: string | null };

const done = (message: string): AdminActionState => ({ error: null, message });
const failed = (error: string): AdminActionState => ({ error, message: null });
const field = (formData: FormData, name: string) => formData.get(name) ?? undefined;

function refreshOrder(orderId: number) {
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
}

export async function buyLabelAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = buyLabelSchema.safeParse({
    orderId: field(formData, "orderId"),
    packageId: field(formData, "packageId") || undefined,
  });
  if (!parsed.success) return failed("That order could not be found.");

  const result = await buyLabel(parsed.data.orderId, parsed.data.packageId ?? null, {
    db: getDb(),
    shippo: getShippo(),
    sendEmail,
  });
  refreshOrder(parsed.data.orderId);
  return result.ok ? done(result.message) : failed(result.error);
}

/** Saves the package chosen for one order (empty = use the recommended package). */
export async function setOrderPackageAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = setOrderPackageSchema.safeParse({
    orderId: field(formData, "orderId"),
    packageId: field(formData, "packageId") ?? "",
  });
  if (!parsed.success) return failed("That package could not be found.");

  const [result] = await setOrderPackage(getDb(), [parsed.data.orderId], parsed.data.packageId);
  refreshOrder(parsed.data.orderId);
  return result.ok ? done("Package saved.") : failed(result.error);
}

/** Saves, or with a blank field clears, the weight from a scale for one order. */
export async function setActualWeightAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = actualWeightSchema.safeParse({
    orderId: field(formData, "orderId"),
    weightOz: formData.get("clear") ? "" : (field(formData, "weightOz") ?? ""),
  });
  if (!parsed.success) return failed(firstIssue(parsed.error));

  const result = await setOrderActualWeight(getDb(), parsed.data.orderId, parsed.data.weightOz);
  refreshOrder(parsed.data.orderId);
  if (!result.ok) return failed(result.error);
  return done(parsed.data.weightOz === null ? "Scale weight cleared." : "Scale weight saved.");
}

/** What the bulk actions return: a message for the whole request, or one result per order. */
export type BulkActionResult = { error: string } | { error: null; results: OrderResult[] };

function refreshList() {
  revalidatePath("/admin/orders");
  revalidatePath("/admin/orders/[id]", "page");
  revalidatePath("/admin");
}

/** Sets (or, with `packageId: null`, resets to the recommended package) the package on up to 100 orders. */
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
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = setFulfillmentFormSchema.safeParse({
    orderId: field(formData, "orderId"),
    to: field(formData, "to"),
  });
  if (!parsed.success) return failed("That status could not be set.");

  const [result] = await setFulfillmentStatus(getDb(), [parsed.data.orderId], parsed.data.to);
  refreshOrder(parsed.data.orderId);
  return result.ok ? done("Status changed.") : failed(result.error);
}

export async function resendShippedEmailAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = orderIdSchema.safeParse({ orderId: field(formData, "orderId") });
  if (!parsed.success) return failed("That order could not be found.");

  const result = await resendShippedEmail(parsed.data.orderId, { db: getDb(), sendEmail });
  refreshOrder(parsed.data.orderId);
  return result.ok ? done(result.message) : failed(result.error);
}

/** Clears the needs-attention flag. The reason stays on the order as a record. */
export async function resolveAttentionAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = orderIdSchema.safeParse({ orderId: field(formData, "orderId") });
  if (!parsed.success) return failed("That order could not be found.");

  await getDb()
    .update(orders)
    .set({ needsAttention: false })
    .where(eq(orders.id, parsed.data.orderId));
  refreshOrder(parsed.data.orderId);
  return done("Marked as resolved.");
}

function revalidatePackages() {
  revalidatePath("/admin/packages");
  revalidatePath("/admin/orders/[id]", "page");
}

/** Creates a preset, or updates one when the form carries a `packageId`. */
export async function savePackageAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = packageSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return failed(firstIssue(parsed.error));

  const rawId = formData.get("packageId");
  if (rawId) {
    const id = packageIdSchema.safeParse({ packageId: rawId });
    if (!id.success) return failed("That package could not be found.");
    const found = await updatePackage(getDb(), id.data.packageId, parsed.data);
    if (!found) return failed("That package no longer exists.");
    revalidatePackages();
    return done("Saved.");
  }

  await createPackage(getDb(), parsed.data);
  revalidatePackages();
  return done("Package added.");
}

export async function deletePackageAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = packageIdSchema.safeParse({ packageId: field(formData, "packageId") });
  if (!parsed.success) return failed("That package could not be found.");
  await deletePackage(getDb(), parsed.data.packageId);
  revalidatePackages();
  return done("Package deleted.");
}
