import "server-only";
import { reportError } from "@/lib/monitoring";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb, products } from "@/lib/db";
import { fail, type ActionState } from "./parse";

/**
 * Runs the body of an action. Anything unexpected (database down, S3 error...)
 * becomes a friendly message instead of a crash page; details go to the server log.
 * Call `requireAdmin()` and `redirect()` OUTSIDE this: they work by throwing.
 */
export async function guard<T>(body: () => Promise<T>): Promise<T | ActionState> {
  try {
    return await body();
  } catch (error) {
    reportError(error, { label: "Admin action failed" });
    return fail("Something went wrong on our side. Please try again in a moment.");
  }
}

export function isActionState(value: unknown): value is ActionState {
  return typeof value === "object" && value !== null && "status" in value && "message" in value;
}

/** Refreshes admin pages and the storefront pages that show this catalog data. */
export function revalidateCatalog(options: {
  adminPaths?: string[];
  productSlugs?: string[];
  collectionSlugs?: string[];
  /** Collections appear in the site header: refresh every storefront page. */
  navigation?: boolean;
}): void {
  for (const path of options.adminPaths ?? []) revalidatePath(path);
  revalidatePath("/");
  revalidatePath("/collections/all");
  for (const slug of options.productSlugs ?? []) revalidatePath(`/products/${slug}`);
  for (const slug of options.collectionSlugs ?? []) revalidatePath(`/collections/${slug}`);
  if (options.navigation) revalidatePath("/", "layout");
}

export async function productSlugFor(productId: number): Promise<string | undefined> {
  const [row] = await getDb()
    .select({ slug: products.slug })
    .from(products)
    .where(eq(products.id, productId));
  return row?.slug;
}
