"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/dal";
import { guard } from "@/lib/forms/guard";
import { getDb } from "@/lib/db";
import { isActionState, RELOAD_STATE, revalidateCatalog } from "./action-utils";
import {
  addProductToCollection,
  createCollection,
  deleteCollection,
  moveProductInCollection,
  removeProductFromCollection,
  updateCollection,
} from "./collections";
import {
  collectionSchema,
  fail,
  formStrings,
  idSchema,
  ok,
  zodFailure,
  type ActionState,
} from "./parse";

function refreshCollections(id?: number, slugs: string[] = []) {
  revalidateCatalog({
    adminPaths: ["/admin/collections", ...(id ? [`/admin/collections/${id}`] : []), "/admin/products"],
    collectionSlugs: slugs,
    navigation: true,
  });
}

export async function createCollectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = collectionSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  const result = await guard(() => createCollection(getDb(), parsed.data), { label: "Admin action failed" });
  if (isActionState(result)) return result;
  if (!result.ok) return result.state;

  refreshCollections();
  redirect(`/admin/collections/${result.id}?created=1`);
}

export async function updateCollectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("collectionId"));
  if (!id.success) return RELOAD_STATE;
  const parsed = collectionSchema.safeParse(formStrings(formData));
  if (!parsed.success) return zodFailure(parsed.error);

  const result = await guard(() => updateCollection(getDb(), id.data, parsed.data), { label: "Admin action failed" });
  if (isActionState(result)) return result;
  if (!result.ok) return result.state;

  refreshCollections(id.data, [result.slug, result.previousSlug]);
  return ok("Saved.");
}

export async function deleteCollectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = idSchema.safeParse(formData.get("collectionId"));
  if (!id.success) return RELOAD_STATE;

  const result = await guard(() => deleteCollection(getDb(), id.data), { label: "Admin action failed" });
  if (result.status !== "success") return result;

  refreshCollections(undefined, "slug" in result && result.slug ? [result.slug] : []);
  redirect("/admin/collections?deleted=1");
}

const membershipSchema = z.object({
  collectionId: idSchema,
  productId: idSchema,
  intent: z.enum(["add", "remove", "up", "down"]),
});

/** Add a product to a collection, remove it, or move it up or down within the collection. */
export async function collectionProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = membershipSchema.safeParse(formStrings(formData));
  if (!parsed.success) return parsed.error.issues.some((i) => i.path[0] === "productId")
    ? fail("Choose a product first.", { productId: "Choose a product." })
    : RELOAD_STATE;
  const { collectionId, productId, intent } = parsed.data;

  return guard(async () => {
    const db = getDb();
    const state =
      intent === "add"
        ? await addProductToCollection(db, collectionId, productId)
        : intent === "remove"
          ? await removeProductFromCollection(db, collectionId, productId)
          : await moveProductInCollection(db, collectionId, productId, intent === "up" ? -1 : 1);
    if (state.status === "success") refreshCollections(collectionId);
    return state;
  }, { label: "Admin action failed" });
}
