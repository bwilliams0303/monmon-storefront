"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/dal";
import { guard } from "@/lib/forms/guard";
import { getDb, variants } from "@/lib/db";
import { refreshProduct, RELOAD_STATE } from "./action-utils";
import { formStrings, idSchema, variantSchema, zodFailure, type ActionState } from "./parse";
import { addVariant, setVariantActive, updateVariant } from "./variants";

async function productIdOfVariant(variantId: number): Promise<number | undefined> {
  const [row] = await getDb()
    .select({ productId: variants.productId })
    .from(variants)
    .where(eq(variants.id, variantId));
  return row?.productId;
}

export async function addVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const productId = idSchema.safeParse(formData.get("productId"));
  if (!productId.success) return RELOAD_STATE;
  const parsed = variantSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  return guard(async () => {
    const state = await addVariant(getDb(), productId.data, parsed.data);
    if (state.status === "success") await refreshProduct(productId.data);
    return state;
  }, { label: "Admin action failed" });
}

export async function updateVariantAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const variantId = idSchema.safeParse(formData.get("variantId"));
  if (!variantId.success) return RELOAD_STATE;
  const parsed = variantSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  return guard(async () => {
    const state = await updateVariant(getDb(), variantId.data, parsed.data);
    const productId = await productIdOfVariant(variantId.data);
    if (state.status === "success" && productId) await refreshProduct(productId);
    return state;
  }, { label: "Admin action failed" });
}

const activeSchema = z.object({
  variantId: idSchema,
  active: z.enum(["true", "false"]),
});

/** Hide a size/color from the store, or bring it back. */
export async function setVariantActiveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = activeSchema.safeParse(formStrings(formData));
  if (!parsed.success) return RELOAD_STATE;

  return guard(async () => {
    const state = await setVariantActive(getDb(), parsed.data.variantId, parsed.data.active === "true");
    const productId = await productIdOfVariant(parsed.data.variantId);
    if (state.status === "success" && productId) await refreshProduct(productId);
    return state;
  }, { label: "Admin action failed" });
}
