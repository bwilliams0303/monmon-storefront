"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, orders } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { setOrderPackage } from "@/lib/orders/package";
import { buyLabel, resendShippedEmail } from "@/lib/shipping/buy-label";
import { getShippo } from "@/lib/shipping/shippo";
import {
  createPackage,
  deletePackage,
  setDefaultPackage,
  updatePackage,
} from "./packages";
import {
  buyLabelSchema,
  firstIssue,
  orderIdSchema,
  packageIdSchema,
  packageSchema,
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

/** Saves the package chosen for one order (empty = use the default preset). */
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

export async function setDefaultPackageAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdmin();
  const parsed = packageIdSchema.safeParse({ packageId: field(formData, "packageId") });
  if (!parsed.success) return failed("That package could not be found.");
  const found = await setDefaultPackage(getDb(), parsed.data.packageId);
  revalidatePackages();
  return found ? done("Default package changed.") : failed("That package no longer exists.");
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
