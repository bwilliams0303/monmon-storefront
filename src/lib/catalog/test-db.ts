// Helpers for DB-backed catalog tests (not imported by app code).
import { drizzle } from "drizzle-orm/neon-serverless";
import { expect } from "vitest";
import { createPool } from "@/lib/db/connect";
import * as schema from "@/lib/db/schema";

export const databaseUrl = process.env.DATABASE_URL;

export function createTestDb() {
  const pool = createPool(databaseUrl ?? "postgres://unused@localhost/unused");
  const db = drizzle({ client: pool, schema });
  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  class Rollback extends Error {}

  /** Runs `fn` in a transaction that is always rolled back, so tests leave no data behind. */
  async function inRollback(fn: (tx: Tx) => Promise<void>) {
    await expect(
      db.transaction(async (tx) => {
        await fn(tx);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  }

  return { pool, db, inRollback };
}

export type TestTx = Parameters<
  Parameters<ReturnType<typeof createTestDb>["db"]["transaction"]>[0]
>[0];

export const { products, variants, images, collections, productCollections, stockHolds } =
  schema;

export const tag = () => crypto.randomUUID().slice(0, 8);

/**
 * Timeout for tests that fire several database calls at once. Each call takes its own pooled connection,
 * so the pool has to open up to 10 new connections (WebSocket + Postgres sign-in through the local
 * wsproxy) mid-test. On a busy laptop (load average ~130) that took 3.4-4.7 s, against 0.1-0.2 s for
 * the work itself, and vitest's 5 s default timed out. The work being tested is still fast; this only
 * leaves room for opening connections.
 */
export const CONCURRENT_TEST_TIMEOUT_MS = 30_000;
