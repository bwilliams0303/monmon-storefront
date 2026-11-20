import "server-only";
import { and, asc, eq, ne, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { isAudienceSlug } from "@/lib/catalog/audience-content";
import { AUDIENCES } from "@/lib/catalog/shop";
import { slugSchema } from "@/lib/catalog/schemas";
import { collections, productCollections, products, type CollectionKind, type Db } from "@/lib/db";
import { isUniqueViolation, type Executor } from "./db-utils";
import { fail, moveItem, ok, slugify, type ActionState, type collectionSchema } from "./parse";

export type CollectionInput = z.output<typeof collectionSchema>;

export type CollectionListRow = {
  id: number;
  name: string;
  slug: string;
  kind: CollectionKind;
  productCount: number;
};

export async function listCollections(db: Db): Promise<CollectionListRow[]> {
  const rows = await db
    .select({
      id: collections.id,
      name: collections.name,
      slug: collections.slug,
      kind: collections.kind,
      productCount: sql<number>`count(${productCollections.productId})::int`,
    })
    .from(collections)
    .leftJoin(productCollections, eq(productCollections.collectionId, collections.id))
    .groupBy(collections.id)
    // Prints keep the order the shop shows them in (oldest first); the rest go alphabetically.
    .orderBy(asc(collections.id));
  return rows;
}

export type CollectionOption = { id: number; name: string; kind: CollectionKind };

/** Every collection, A to Z, for the pick lists on the product forms. */
export async function listCollectionOptions(db: Db): Promise<CollectionOption[]> {
  return db
    .select({ id: collections.id, name: collections.name, kind: collections.kind })
    .from(collections)
    .orderBy(asc(collections.name));
}

/** Cuts follow the fixed order in code (header order), prints are oldest first, groups are A to Z. */
export function groupCollections(rows: readonly CollectionListRow[]) {
  const cutOrder = (slug: string) => {
    const index = AUDIENCES.findIndex((a) => a.slug === slug);
    return index === -1 ? AUDIENCES.length : index;
  };
  return {
    prints: rows.filter((r) => r.kind === "print"),
    cuts: rows.filter((r) => r.kind === "cut").sort((a, b) => cutOrder(a.slug) - cutOrder(b.slug)),
    others: rows
      .filter((r) => r.kind === "other")
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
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
  // The slugs of the cuts belong to the fixed list in code, even if that cut's row doesn't exist yet.
  if (isAudienceSlug(slug)) {
    return {
      ok: false,
      state: fail("Please fix the highlighted fields.", {
        slug: "That web address belongs to one of the cuts (Women, Men, Kids, Baby, Dog). Choose another.",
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
      // Cuts can't be made here (input.kind has no "cut"); a missing kind means a print.
      .values({
        name: input.name,
        slug: resolved.slug,
        description: input.description,
        kind: input.kind ?? "print",
      })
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

  // A cut is part of the fixed list in code: only its description can change.
  if (current.kind === "cut") {
    await db.update(collections).set({ description: input.description }).where(eq(collections.id, id));
    return { ok: true, slug: current.slug, previousSlug: current.slug };
  }

  const resolved = await resolveCollectionSlug(db, input, id);
  if (!resolved.ok) return resolved;
  try {
    await db
      .update(collections)
      .set({
        name: input.name,
        slug: resolved.slug,
        description: input.description,
        kind: input.kind ?? current.kind,
      })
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
  // Cuts are never deleted: the header and shop filters are built from them.
  const [row] = await db
    .delete(collections)
    .where(and(eq(collections.id, id), ne(collections.kind, "cut")))
    .returning();
  if (!row) {
    const [cut] = await db.select({ name: collections.name }).from(collections).where(eq(collections.id, id));
    return fail(cut ? `${cut.name} is one of the fixed cuts and can't be deleted.` : "That collection no longer exists.");
  }
  return { ...ok("Collection deleted. Its products are still in the shop."), slug: row.slug };
}

/** Puts a product at the end of a collection (does nothing if it is already in it). */
export async function addToCollectionEnd(db: Executor, productId: number, collectionId: number) {
  await db
    .insert(productCollections)
    .values({
      productId,
      collectionId,
      position: sql`(select coalesce(max(${productCollections.position}) + 1, 0) from ${productCollections} where ${productCollections.collectionId} = ${collectionId})`,
    })
    .onConflictDoNothing();
}

export async function addProductToCollection(
  db: Db,
  collectionId: number,
  productId: number,
): Promise<ActionState> {
  const [collection] = await db
    .select({ id: collections.id, kind: collections.kind })
    .from(collections)
    .where(eq(collections.id, collectionId));
  const [product] = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId));
  if (!collection || !product) return fail("That collection or product no longer exists.");
  // The product form allows one print and one cut per product; keep this path to the same rule.
  if (collection.kind === "print" || collection.kind === "cut") {
    const [other] = await db
      .select({ name: collections.name })
      .from(productCollections)
      .innerJoin(collections, eq(collections.id, productCollections.collectionId))
      .where(
        and(
          eq(productCollections.productId, productId),
          eq(collections.kind, collection.kind),
          ne(collections.id, collectionId),
        ),
      )
      .limit(1);
    if (other) {
      return fail(
        `${product.name} is already in ${other.name}. A product can be in only one ${collection.kind}, so change it on the product's page.`,
      );
    }
  }
  await addToCollectionEnd(db, productId, collectionId);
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
