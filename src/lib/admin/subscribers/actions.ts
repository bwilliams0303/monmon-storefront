"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { guard } from "@/lib/forms/guard";
import { unsubscribe } from "@/lib/newsletter/service";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** "Remove someone from the newsletter": unsubscribes the address in Klaviyo (queued if Klaviyo is down). */
export async function removeSubscriberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) {
    return fail("Enter an email address like name@example.com.", { email: "Enter a valid email address." });
  }

  return guard(
    async () => {
      const outcome = await unsubscribe(getDb(), parsed.data);
      revalidatePath("/admin/subscribers");
      switch (outcome) {
        case "sent":
          return ok("Done. That address was removed from the newsletter in Klaviyo.");
        case "queued":
          return ok(
            "Klaviyo isn't answering right now. The removal is saved and will be sent automatically, usually within about 15 minutes.",
          );
        case "logged":
          return ok("Klaviyo isn't connected on this computer, so nothing was sent.");
        case "rejected":
          return fail("Klaviyo refused this request. Check the address, or remove it in Klaviyo directly.");
      }
    },
    {
      label: "Removing a newsletter subscriber failed",
      message: "Something went wrong on our side. Nothing was changed. Please try again.",
    },
  );
}
