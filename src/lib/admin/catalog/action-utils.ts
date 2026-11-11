import "server-only";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb, products } from "@/lib/db";
import { fail, type ActionState } from "./parse";

/** What an action returns when its form fields are not what the page sends (a stale or tampered page). */
export const RELOAD_STATE = fail("Something is off with this page. Please reload it.");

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

/** Refreshes the admin pages and the storefront page for one product after its photos or sizes change. */
export async function refreshProduct(productId: number) {
  const slug = await productSlugFor(productId);
  revalidateCatalog({
    adminPaths: ["/admin/products", `/admin/products/${productId}`],
    productSlugs: slug ? [slug] : [],
  });
}
