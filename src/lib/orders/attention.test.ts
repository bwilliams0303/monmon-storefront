import { afterAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { createTestDb, databaseUrl, tag } from "@/lib/catalog/test-db";
import { orders } from "@/lib/db";
import { appendAttentionReason } from "./attention";

describe.skipIf(!databaseUrl)("appendAttentionReason (integration)", () => {
  const { pool, db } = createTestDb();
  const sessionPrefix = `cs_test_attention_${tag()}_`;
  let counter = 0;

  afterAll(async () => {
    await db.delete(orders).where(like(orders.stripeCheckoutSessionId, `${sessionPrefix}%`));
    await pool.end();
  });

  async function appendTo(reason: string | null, note: string) {
    const [order] = await db
      .insert(orders)
      .values({
        stripeCheckoutSessionId: `${sessionPrefix}${++counter}`,
        email: "buyer@example.com",
        subtotalCents: 5000,
        totalCents: 5800,
        attentionReason: reason,
      })
      .returning();
    await db
      .update(orders)
      .set({ needsAttention: true, attentionReason: appendAttentionReason(note) })
      .where(eq(orders.id, order.id));
    return (await db.select().from(orders).where(eq(orders.id, order.id)))[0].attentionReason;
  }

  it("uses the note alone when there is no reason yet", async () => {
    expect(await appendTo(null, "A note.")).toBe("A note.");
  });

  it("uses the note alone, with no leading space, when the reason is empty", async () => {
    expect(await appendTo("", "A note.")).toBe("A note.");
  });

  it("adds the note after an existing reason", async () => {
    expect(await appendTo("A", "note")).toBe("A note");
  });

  it("passes a note with quotes through safely", async () => {
    expect(await appendTo("A", "it's a 'note'")).toBe("A it's a 'note'");
  });
});
