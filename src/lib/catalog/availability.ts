import "server-only";
import { and, eq, gt, inArray, sql, sum } from "drizzle-orm";
import { getDb, stockHolds, variants, type Db } from "@/lib/db";

/** Anything that can run `select` queries: the db itself or a transaction. */
export type Queryable = Pick<Db, "select">;

/** Pure rule: on-hand stock minus held units, never below 0. */
export function availableUnits(stock: number, held: number): number {
  return Math.max(0, stock - held);
}

/**
 * Units a shopper can buy right now, per variant:
 * `variants.stock` minus the sum of quantities of `stock_holds` with status
 * 'active' and `expires_at > now()`, floored at 0.
 *
 * Returns a Map of variantId -> available units. Ids that do not exist are
 * absent from the map. This does not look at `variants.active`; callers filter.
 * Always reads the database (no caching) so stock shown to shoppers is fresh.
 * Reused by checkout in a later phase.
 */
export async function getVariantAvailability(
  variantIds: readonly number[],
  db?: Queryable,
): Promise<Map<number, number>> {
  const result = new Map<number, number>();
  if (variantIds.length === 0) return result;

  const rows = await (db ?? getDb())
    .select({
      variantId: variants.id,
      stock: variants.stock,
      held: sum(stockHolds.quantity).mapWith(Number),
    })
    .from(variants)
    .leftJoin(
      stockHolds,
      and(
        eq(stockHolds.variantId, variants.id),
        eq(stockHolds.status, "active"),
        gt(stockHolds.expiresAt, sql`now()`),
      ),
    )
    .where(inArray(variants.id, [...new Set(variantIds)]))
    .groupBy(variants.id);

  for (const row of rows) {
    result.set(row.variantId, availableUnits(row.stock, row.held ?? 0));
  }
  return result;
}
