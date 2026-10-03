import "server-only";
import { and, asc, eq, ne, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { slugSchema } from "@/lib/catalog/schemas";
import { collections, productCollections, products, type Db } from "@/lib/db";
import { isUniqueViolation } from "./db-utils";
import { fail, moveItem, ok, slugify, type ActionState, type collectionSchema } from "./parse";

export type CollectionInput = z.output<typeof collectionSchema>;

export type CollectionListRow = {
  id: number;
  name: string;
  slug: string;
  productCount: number;
};

export async function listCollections(db: Db): Promise<CollectionListRow[]> {
  const rows = await db
    .select({
      id: collections.id,
      name: collections.name,
      slug: collections.slug,
      productCount: sql<number>`count(${productCollections.productId})::int`,
    })
    .from(collections)
    .leftJoin(productCollections, eq(productCollections.collectionId, collections.id))
    .groupBy(collections.id)
    .orderBy(asc(collections.name));
  return rows;
}

export type CollectionDetail = {
  collection: typeof collections.$inferSelect;
  products: { id: number; name: string; status: string }[];
  /** Products not yet in the collection, for the "add" menu. */
  others: { id: number; name: string }[];
};

export async function getCollectionForAdmin(
  db: Db,
  id: number,
): Promise<CollectionDetail | null> {
  const [collection] = await db.select().from(collections).where(eq(collections.id, id));
  if (!collection) return null;

  const members = await db
    .select({ id: products.id, name: products.name, status: products.status })
    .from(productCollections)
    .innerJoin(products, eq(products.id, productCollections.productId))
    .where(eq(productCollections.collectionId, id))
    .orderBy(asc(productCollections.position), asc(products.id));
  const memberIds = members.map((m) => m.id);
  const others = await db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(memberIds.length > 0 ? notInArray(products.id, memberIds) : undefined)
    .orderBy(asc(products.name));
  return { collection, products: members, others };
}

type ResolvedSlug = { ok: true; slug: string } | { ok: false; state: ActionState };

async function resolveCollectionSlug(
  db: Db,
  input: CollectionInput,
  exceptId?: number,
): Promise<ResolvedSlug> {
  const slug = input.slug || slugify(input.name);
  if (!slugSchema.safeParse(slug).success) {
    return {
      ok: false,
      state: fail("Please fix the highlighted fields.", {
        slug: "Use only letters, numbers and dashes in the web address.",
      }),
    };
  }
  // "all" is the built-in /collections/all page.
  const [taken] = await db
    .select({ id: collections.id })
    .from(collections)
    .where(and(eq(collections.slug, slug), exceptId ? ne(collections.id, exceptId) : undefined));
  if (taken || slug === "all") {
    return {
      ok: false,
      state: fail("Please fix the highlighted fields.", {
        slug: "Another collection already uses this web address.",
      }),
    };
  }
  return { ok: true, slug };
}

export async function createCollection(
  db: Db,
  input: CollectionInput,
): Promise<{ ok: true; id: number } | { ok: false; state: ActionState }> {
  const resolved = await resolveCollectionSlug(db, input);
  if (!resolved.ok) return resolved;
  try {
    const [row] = await db
      .insert(collections)
      .values({ name: input.name, slug: resolved.slug, description: input.description })
      .returning({ id: collections.id });
    return { ok: true, id: row.id };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        state: fail("Please fix the highlighted fields.", {
          slug: "Another collection already uses this web address.",
        }),
      };
    }
    throw error;
  }
}

export async function updateCollection(
  db: Db,
  id: number,
  input: CollectionInput,
): Promise<{ ok: true; slug: string; previousSlug: string } | { ok: false; state: ActionState }> {
  const [current] = await db.select().from(collections).where(eq(collections.id, id));
  if (!current) return { ok: false, state: fail("That collection no longer exists.") };
  const resolved = await resolveCollectionSlug(db, input, id);
  if (!resolved.ok) return resolved;
  try {
    await db
      .update(collections)
      .set({ name: input.name, slug: resolved.slug, description: input.description })
      .where(eq(collections.id, id));
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        state: fail("Please fix the highlighted fields.", {
          slug: "Another collection already uses this web address.",
        }),
      };
    }
    throw error;
  }
  return { ok: true, slug: resolved.slug, previousSlug: current.slug };
}

/** Deletes the collection only; its products stay in the shop. */
export async function deleteCollection(db: Db, id: number): Promise<ActionState & { slug?: string }> {
  const [row] = await db.delete(collections).where(eq(collections.id, id)).returning();
  if (!row) return fail("That collection no longer exists.");
  return { ...ok("Collection deleted. Its products are still in the shop."), slug: row.slug };
}

export async function addProductToCollection(
  db: Db,
  collectionId: number,
  productId: number,
): Promise<ActionState> {
  const [collection] = await db.select({ id: collections.id }).from(collections).where(eq(collections.id, collectionId));
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId));
  if (!collection || !product) return fail("That collection or product no longer exists.");
  await db
    .insert(productCollections)
    .values({
      productId,
      collectionId,
      position: sql`(select coalesce(max(${productCollections.position}) + 1, 0) from ${productCollections} where ${productCollections.collectionId} = ${collectionId})`,
    })
    .onConflictDoNothing();
  return ok("Added.");
}

export async function removeProductFromCollection(
  db: Db,
  collectionId: number,
  productId: number,
): Promise<ActionState> {
  await db
    .delete(productCollections)
    .where(
      and(
        eq(productCollections.collectionId, collectionId),
        eq(productCollections.productId, productId),
      ),
    );
  return ok("Removed from the collection.");
}

/** Moves a product one place earlier (-1) or later (+1) within a collection; positions are renumbered 0..n. */
export async function moveProductInCollection(
  db: Db,
  collectionId: number,
  productId: number,
  direction: -1 | 1,
): Promise<ActionState> {
  await db.transaction(async (tx) => {
    const members = await tx
      .select({ productId: productCollections.productId })
      .from(productCollections)
      .where(eq(productCollections.collectionId, collectionId))
      .orderBy(asc(productCollections.position), asc(productCollections.productId));
    const index = members.findIndex((m) => m.productId === productId);
    const reordered = moveItem(members, index, direction);
    for (const [position, member] of reordered.entries()) {
      await tx
        .update(productCollections)
        .set({ position })
        .where(
          and(
            eq(productCollections.collectionId, collectionId),
            eq(productCollections.productId, member.productId),
          ),
        );
    }
  });
  return ok("Moved.");
}
