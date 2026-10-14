"use server";

import { revalidatePath } from "next/cache";
import { fail, formStrings, idSchema, zodFailure, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { turnOffOneTimeCode, updateThankYouOffer } from "./one-time";
import { discountFormSchema, offerFormSchema } from "./parse";
import { createDiscount, deactivateDiscount, reactivateDiscount } from "./service";

const unexpected = fail("Something went wrong on our side. Nothing was changed. Please try again.");

export async function createDiscountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = discountFormSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  try {
    const state = await createDiscount({ db: getDb(), stripe: getStripe() }, parsed.data);
    if (state.status === "success") revalidatePath("/admin/discounts");
    return state;
  } catch (error) {
    console.error("Creating a discount failed:", error);
    return unexpected;
  }
}

export async function deactivateDiscountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("discountId"));
  if (!id.success) return fail("Something is off with this page. Please reload it.");

  try {
    const state = await deactivateDiscount({ db: getDb(), stripe: getStripe() }, id.data);
    if (state.status === "success") revalidatePath("/admin/discounts");
    return state;
  } catch (error) {
    console.error("Deactivating a discount failed:", error);
    return unexpected;
  }
}

export async function reactivateDiscountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("discountId"));
  if (!id.success) return fail("Something is off with this page. Please reload it.");

  try {
    const state = await reactivateDiscount({ db: getDb(), stripe: getStripe() }, id.data);
    if (state.status === "success") revalidatePath("/admin/discounts");
    return state;
  } catch (error) {
    console.error("Switching a discount back on failed:", error);
    return unexpected;
  }
}

export async function turnOffOneTimeCodeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("discountId"));
  if (!id.success) return fail("Something is off with this page. Please reload it.");

  try {
    const state = await turnOffOneTimeCode({ db: getDb(), stripe: getStripe() }, id.data);
    if (state.status === "success") revalidatePath("/admin/discounts");
    return state;
  } catch (error) {
    console.error("Turning off a one-time code failed:", error);
    return unexpected;
  }
}

export async function updateThankYouOfferAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = offerFormSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  try {
    const state = await updateThankYouOffer(getDb(), parsed.data);
    revalidatePath("/admin/discounts");
    return state;
  } catch (error) {
    console.error("Saving the thank-you offer failed:", error);
    return unexpected;
  }
}
