import { createPool } from "../src/lib/db/connect";

/**
 * Tiny DB helpers for assertions the UI can't show (stock holds, stock levels).
 * Uses the same DATABASE_URL as the app (Docker Postgres locally, the service container
 * in CI). Each call opens and closes its own pool so nothing keeps the worker alive.
 */
async function query<T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see README, e2e section).");
  const pool = createPool(url);
  try {
    const result = await pool.query(text, params);
    return result.rows as T[];
  } finally {
    await pool.end();
  }
}

export async function variantBySku(sku: string): Promise<{ id: number; stock: number }> {
  const rows = await query<{ id: number; stock: number }>(
    "select id, stock from variants where sku = $1",
    [sku],
  );
  if (rows.length !== 1) throw new Error(`No variant with sku ${sku}. Did you run npm run db:seed?`);
  return rows[0];
}

/** Holds that currently count against availability (active and not yet expired). */
export async function activeHoldCount(variantId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    "select count(*) as n from stock_holds where variant_id = $1 and status = 'active' and expires_at > now()",
    [variantId],
  );
  return Number(rows[0].n);
}

export async function holdsByStatus(variantId: number): Promise<Record<string, number>> {
  const rows = await query<{ status: string; n: string }>(
    "select status, count(*) as n from stock_holds where variant_id = $1 group by status",
    [variantId],
  );
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

/** Release every active hold on a variant (test cleanup, so a failed run can't leave stock held). */
export async function releaseActiveHolds(variantId: number): Promise<void> {
  await query(
    "update stock_holds set status = 'released' where variant_id = $1 and status = 'active'",
    [variantId],
  );
}

/** Put on-hand stock back (used only by the Stripe test, which really sells one unit). */
export async function setStock(variantId: number, stock: number): Promise<void> {
  await query("update variants set stock = $2 where id = $1", [variantId, stock]);
}

/** Number of order lines that reference this variant (orders are only created by the webhook). */
export async function orderItemCount(variantId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    "select count(*) as n from order_items where variant_id = $1",
    [variantId],
  );
  return Number(rows[0].n);
}

/**
 * Clear rate-limit counters. All local and CI e2e traffic shares one client key ("local" under
 * `next dev`, "unknown" under `next start` with no proxy), so repeated runs would otherwise hit the
 * checkout and password-reset limits. Test databases only.
 */
export async function clearRateLimits(): Promise<void> {
  await query("delete from rate_limit_hits");
}
