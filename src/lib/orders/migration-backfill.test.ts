import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, databaseUrl } from "@/lib/catalog/test-db";

// Runs the REAL backfill statement from drizzle/0005_order_status_split.sql against a
// temporary table shaped like the pre-migration orders table, inside a rolled-back
// transaction. (The enum types it casts to come from the already-migrated database.)
const migration = readFileSync(
  fileURLToPath(new URL("../../../drizzle/0005_order_status_split.sql", import.meta.url)),
  "utf8",
);
const backfill = migration
  .split("--> statement-breakpoint")
  .map((statement) => statement.trim())
  .find((statement) => statement.includes('UPDATE "orders"'));

describe.skipIf(!databaseUrl)("order status migration backfill", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  it("finds the backfill statement in the migration", () => {
    expect(backfill).toBeDefined();
  });

  it("maps the old status, shipped_at and shipping name to the new columns", async () => {
    await inRollback(async (tx) => {
      await tx.execute(sql`
        create temp table orders_backfill_test (
          id serial primary key,
          status text not null,
          shipped_at timestamptz,
          shipping_address jsonb,
          customer_name text,
          payment_status payment_status not null default 'paid',
          fulfillment_status fulfillment_status not null default 'unfulfilled'
        ) on commit drop`);
      const shippedAt = "2026-10-04T12:00:00Z";
      await tx.execute(sql`
        insert into orders_backfill_test (id, status, shipped_at, shipping_address) values
          (1, 'paid', null, '{"name": "Ada Lovelace"}'),
          (2, 'shipped', ${shippedAt}, '{"name": "Test"}'),
          (3, 'refunded', null, null),
          (4, 'refunded', ${shippedAt}, '{"name": "  "}'),
          (5, 'partially_refunded', null, '{}'),
          (6, 'partially_refunded', ${shippedAt}, '{"name": "Grace"}'),
          (7, 'canceled', null, null)`);

      await tx.execute(sql.raw(backfill!.replace('UPDATE "orders"', "UPDATE orders_backfill_test")));

      const result = await tx.execute(
        sql`select id, payment_status, fulfillment_status, customer_name from orders_backfill_test order by id`,
      );
      expect(
        result.rows.map((r) => [r.id, r.payment_status, r.fulfillment_status, r.customer_name]),
      ).toEqual([
        [1, "paid", "unfulfilled", "Ada Lovelace"],
        [2, "paid", "shipped", "Test"],
        [3, "refunded", "canceled", null],
        [4, "refunded", "shipped", null],
        [5, "partially_refunded", "unfulfilled", null],
        [6, "partially_refunded", "shipped", "Grace"],
        [7, "paid", "canceled", null],
      ]);
    });
  });
});
