"use server";

import { revalidatePath } from "next/cache";
import { fail, formStrings, type ActionState } from "@/lib/admin/catalog/parse";
import { authConfig } from "@/lib/auth/config";
import { upsertCustomer } from "@/lib/auth/customer";
import { getSession } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { submitReview } from "./service";

export async function submitReviewAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await getSession();
  if (!session) return fail("Please sign in to leave a review.");

  try {
    const db = getDb();
    const customer = await upsertCustomer(db, session, authConfig().adminEmails);
    const result = await submitReview(db, customer.id, formStrings(formData));
    if (result.status === "success") {
      revalidatePath(`/products/${result.productSlug}`);
      revalidatePath("/admin/reviews");
      return { status: "success", message: result.message };
    }
    return fail(result.message, result.fieldErrors);
  } catch (error) {
    console.error("Saving a review failed:", error);
    return fail("Something went wrong on our side. Please try again.");
  }
}
