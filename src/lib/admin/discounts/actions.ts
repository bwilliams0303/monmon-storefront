"use server";

import { revalidatePath } from "next/cache";
import { RELOAD_STATE } from "@/lib/admin/catalog/action-utils";
import { formStrings, idSchema, zodFailure, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { guard } from "@/lib/forms/guard";
import { getStripe } from "@/lib/stripe";
import { turnOffOneTimeCode, updateThankYouOffer } from "./one-time";
import { discountFormSchema, offerFormSchema } from "./parse";
import { createDiscount, deactivateDiscount, reactivateDiscount } from "./service";

const UNEXPECTED = "Something went wrong on our side. Nothing was changed. Please try again.";

export async function createDiscountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = discountFormSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  return guard(
    async () => {
      const state = await createDiscount({ db: getDb(), stripe: getStripe() }, parsed.data);
      if (state.status === "success") revalidatePath("/admin/discounts");
      return state;
    },
    { label: "Creating a discount failed", message: UNEXPECTED },
  );
}

export async function deactivateDiscountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("discountId"));
  if (!id.success) return RELOAD_STATE;

  return guard(
    async () => {
      const state = await deactivateDiscount({ db: getDb(), stripe: getStripe() }, id.data);
      if (state.status === "success") revalidatePath("/admin/discounts");
      return state;
    },
    { label: "Deactivating a discount failed", message: UNEXPECTED },
  );
}

export async function reactivateDiscountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("discountId"));
  if (!id.success) return RELOAD_STATE;

  return guard(
    async () => {
      const state = await reactivateDiscount({ db: getDb(), stripe: getStripe() }, id.data);
      if (state.status === "success") revalidatePath("/admin/discounts");
      return state;
    },
    { label: "Switching a discount back on failed", message: UNEXPECTED },
  );
}

export async function turnOffOneTimeCodeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("discountId"));
  if (!id.success) return RELOAD_STATE;

  return guard(
    async () => {
      const state = await turnOffOneTimeCode({ db: getDb(), stripe: getStripe() }, id.data);
      if (state.status === "success") revalidatePath("/admin/discounts");
      return state;
    },
    { label: "Turning off a one-time code failed", message: UNEXPECTED },
  );
}

export async function updateThankYouOfferAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = offerFormSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  return guard(
    async () => {
      const state = await updateThankYouOffer(getDb(), parsed.data);
      revalidatePath("/admin/discounts");
      return state;
    },
    { label: "Saving the thank-you offer failed", message: UNEXPECTED },
  );
}
