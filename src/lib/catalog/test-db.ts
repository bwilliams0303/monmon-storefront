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
