import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { cancelableNow, cancelableWhere } from "./cancel";

const dialect = new PgDialect();

describe("the customer-cancel rule as SQL", () => {
  it("cancelableWhere is exactly this SQL (the claim and the admin list share one rule)", () => {
    const query = dialect.sqlToQuery(cancelableWhere(42)!);
    expect(query.sql).toBe(
      "(\"orders\".\"id\" = $1 and \"orders\".\"payment_status\" = $2 and \"orders\".\"fulfillment_status\" in ($3, $4) and \"orders\".\"shippo_transaction_id\" is null and \"orders\".\"label_claimed_at\" is null and \"orders\".\"canceled_at\" is null and \"orders\".\"created_at\" > now() - make_interval(mins => $5) and not (\"orders\".\"needs_attention\" and coalesce(\"orders\".\"attention_reason\", '') like $6) and (\"orders\".\"cancel_claimed_at\" is null or \"orders\".\"cancel_claimed_at\" < now() - make_interval(mins => $7)))",
    );
    expect(query.params).toEqual([42, "paid", "unfulfilled", "on_hold", 60, "Oversold%", 5]);
  });

  it("cancelableNow is the same rule without the id filter", () => {
    const query = dialect.sqlToQuery(cancelableNow()!);
    expect(query.sql).toBe(
      "(\"orders\".\"payment_status\" = $1 and \"orders\".\"fulfillment_status\" in ($2, $3) and \"orders\".\"shippo_transaction_id\" is null and \"orders\".\"label_claimed_at\" is null and \"orders\".\"canceled_at\" is null and \"orders\".\"created_at\" > now() - make_interval(mins => $4) and not (\"orders\".\"needs_attention\" and coalesce(\"orders\".\"attention_reason\", '') like $5) and (\"orders\".\"cancel_claimed_at\" is null or \"orders\".\"cancel_claimed_at\" < now() - make_interval(mins => $6)))",
    );
    expect(query.params).toEqual(["paid", "unfulfilled", "on_hold", 60, "Oversold%", 5]);
  });
});
