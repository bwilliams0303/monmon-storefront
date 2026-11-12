import { sql } from "drizzle-orm";
import { orders } from "@/lib/db";

/**
 * SQL for `orders.attention_reason` that adds a sentence to whatever reason the order already has,
 * never replacing it (an empty reason counts as none, so there is no leading space).
 */
export function appendAttentionReason(note: string) {
  return sql`case when ${orders.attentionReason} is null or ${orders.attentionReason} = '' then ${note} else ${orders.attentionReason} || ' ' || ${note} end`;
}
