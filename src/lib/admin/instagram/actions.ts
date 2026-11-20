"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb, socialPosts } from "@/lib/db";
import { env } from "@/lib/env";
import { guard } from "@/lib/forms/guard";
import { runInstagramSync } from "@/lib/social/run";

/** "Refresh now": the same sync the daily job runs, on the web server. */
export async function refreshInstagramAction(): Promise<ActionState> {
  await requireAdmin();

  return guard(
    async () => {
      const config = env();
      const result = await runInstagramSync({
        db: getDb(),
        config: {
          bucket: config.IMAGES_BUCKET,
          cdnUrl: config.IMAGES_CDN_URL,
          region: config.AWS_REGION,
          endpoint: config.S3_ENDPOINT,
        },
        secret: config.PASSWORD_RESET_SECRET,
        seedToken: process.env.INSTAGRAM_ACCESS_TOKEN,
      });
      revalidatePath("/admin/instagram");
      if (result.status === "not-connected") {
        return fail("Instagram is not connected yet. Follow the steps above first.");
      }
      if (result.status === "error") {
        return fail(`The refresh did not work. ${result.error ?? ""}`.trim());
      }
      const parts = [
        result.added > 0 ? `${result.added} new ${result.added === 1 ? "post" : "posts"} added` : "No new posts",
        result.removed > 0 ? `${result.removed} old ${result.removed === 1 ? "post" : "posts"} removed` : undefined,
      ].filter(Boolean);
      return ok(`Done. ${parts.join(", ")}.${result.error ? ` Note: ${result.error}.` : ""}`);
    },
    {
      label: "Refreshing Instagram posts failed",
      message: "Something went wrong on our side. Nothing was changed. Please try again.",
    },
  );
}

const toggleSchema = z.object({
  id: z.coerce.number().int().positive(),
  hidden: z.enum(["true", "false"]),
});

/** Hide or show one post on the homepage. */
export async function setPostHiddenAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const parsed = toggleSchema.safeParse({ id: formData.get("id"), hidden: formData.get("hidden") });
  if (!parsed.success) return fail("That post could not be found. Reload the page and try again.");

  return guard(
    async () => {
      await getDb()
        .update(socialPosts)
        .set({ hidden: parsed.data.hidden === "true" })
        .where(eq(socialPosts.id, parsed.data.id));
      revalidatePath("/admin/instagram");
      revalidatePath("/");
      return ok(parsed.data.hidden === "true" ? "Hidden." : "Showing.");
    },
    { label: "Hiding or showing an Instagram post failed" },
  );
}
