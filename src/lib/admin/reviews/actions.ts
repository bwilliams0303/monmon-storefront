"use server";

import { revalidatePath } from "next/cache";
import { reportError } from "@/lib/monitoring";
import { z } from "zod";
import { fail, formStrings, idSchema, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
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
  if (!parsed.success) return fail("Something is off with this page. Please reload it.");

  try {
    const result = await moderateReview(getDb(), parsed.data.reviewId, parsed.data.status);
    if (result.status === "success") {
      revalidatePath("/admin/reviews");
      if (result.productSlug) revalidatePath(`/products/${result.productSlug}`);
    }
    return { status: result.status, message: result.message };
  } catch (error) {
    reportError(error, { label: "Moderating a review failed" });
    return fail("Something went wrong on our side. Please try again.");
  }
}
