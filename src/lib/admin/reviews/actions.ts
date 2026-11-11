"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { RELOAD_STATE } from "@/lib/admin/catalog/action-utils";
import { formStrings, idSchema, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { guard } from "@/lib/forms/guard";
import { moderateReview } from "./service";

const schema = z.object({
  reviewId: idSchema,
  status: z.enum(["pending", "approved", "rejected"]),
});

export async function moderateReviewAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = schema.safeParse(formStrings(formData));
  if (!parsed.success) return RELOAD_STATE;

  return guard(
    async () => {
      const result = await moderateReview(getDb(), parsed.data.reviewId, parsed.data.status);
      if (result.status === "success") {
        revalidatePath("/admin/reviews");
        if (result.productSlug) revalidatePath(`/products/${result.productSlug}`);
      }
      return { status: result.status, message: result.message };
    },
    { label: "Moderating a review failed", message: "Something went wrong on our side. Please try again." },
  );
}
