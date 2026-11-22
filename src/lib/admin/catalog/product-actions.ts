"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/dal";
import { guard } from "@/lib/forms/guard";
import { getDb } from "@/lib/db";
import { isActionState, RELOAD_STATE, revalidateCatalog } from "./action-utils";
import { createProduct, deleteProduct, moveProduct, updateProduct } from "./products";
import { formStrings, idSchema, productSchema, zodFailure, type ActionState } from "./parse";

function readProductForm(formData: FormData, overrides: Record<string, string> = {}) {
  return productSchema.safeParse({
    ...formStrings(formData),
    ...overrides,
    collectionIds: formData.getAll("collectionId"),
  });
}

/** New products start as drafts; the form has no status field. */
export async function createProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = readProductForm(formData, { status: "draft" });
  if (!parsed.success) return zodFailure(parsed.error);

  const result = await guard(() => createProduct(getDb(), parsed.data), { label: "Admin action failed" });
  if (isActionState(result)) return result;
  if (!result.ok) return result.state;

  revalidateCatalog({ adminPaths: ["/admin/products"], navigation: true });
  redirect(`/admin/products/${result.id}?created=1`);
}

export async function updateProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("productId"));
  if (!id.success) return RELOAD_STATE;
  const parsed = readProductForm(formData);
  if (!parsed.success) return zodFailure(parsed.error);

  const result = await guard(() => updateProduct(getDb(), id.data, parsed.data), { label: "Admin action failed" });
  if (isActionState(result)) return result;
  if (!result.ok) return result.state;

  revalidateCatalog({
    adminPaths: ["/admin/products", `/admin/products/${id.data}`, "/admin/collections"],
    productSlugs: [result.slug, result.previousSlug],
    navigation: true,
  });
  return result.state;
}

export async function deleteProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("productId"));
  if (!id.success) return RELOAD_STATE;

  const result = await guard(() => deleteProduct(getDb(), id.data), { label: "Admin action failed" });
  if (isActionState(result)) return result;
  if (!result.ok) return result.state;

  revalidateCatalog({
    adminPaths: ["/admin/products", "/admin/collections"],
    productSlugs: [result.slug],
    navigation: true,
  });
  redirect("/admin/products?deleted=1");
}

const moveSchema = z.object({
  productId: idSchema,
  move: z.enum(["top", "up", "down", "bottom"]),
});

/** Moves a product earlier or later in the hand order that Shop All "Featured" shows. */
export async function moveProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = moveSchema.safeParse(formStrings(formData));
  if (!parsed.success) return RELOAD_STATE;

  return guard(async () => {
    const state = await moveProduct(getDb(), parsed.data.productId, parsed.data.move);
    if (state.status === "success") revalidateCatalog({ adminPaths: ["/admin/products"] });
    return state;
  }, { label: "Admin action failed" });
}
