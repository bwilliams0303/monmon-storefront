"use server";

import { revalidatePath } from "next/cache";
import { reportError } from "@/lib/monitoring";
import { fail, formStrings, type ActionState } from "@/lib/admin/catalog/parse";
import { authConfig } from "@/lib/auth/config";
import { upsertRequestCustomer } from "@/lib/auth/request-customer";
import { getSession } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { consumeRateLimit, waitText } from "@/lib/rate-limit";
import { REVIEW_SUBMIT_LIMIT } from "@/lib/rate-limit/limits";
import { submitReview } from "./service";

export async function submitReviewAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await getSession();
  if (!session) return fail("Please sign in to leave a review.");

  try {
    const db = getDb();
    const customer = await upsertRequestCustomer(db, session, authConfig().adminEmails);
    const limit = await consumeRateLimit(db, `review:${customer.id}`, REVIEW_SUBMIT_LIMIT);
    if (!limit.allowed) {
      return fail(
        `You've sent a lot of reviews recently. Please try again in ${waitText(limit.retryAfterSeconds)}.`,
      );
    }
    const result = await submitReview(db, customer.id, formStrings(formData));
    if (result.status === "success") {
      revalidatePath(`/products/${result.productSlug}`);
      revalidatePath("/admin/reviews");
      return { status: "success", message: result.message };
    }
    return fail(result.message, result.fieldErrors);
  } catch (error) {
    reportError(error, { label: "Saving a review failed" });
    return fail("Something went wrong on our side. Please try again.");
  }
}
