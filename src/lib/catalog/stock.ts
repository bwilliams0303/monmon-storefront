import "server-only";
import { eq, sql } from "drizzle-orm";
import { variants, type Db } from "@/lib/db";

/**
 * Puts units back on the shelf. Call it inside the transaction that decides the units
 * are returning, so they are restocked exactly once.
 *
 * Lines whose variant was deleted from the catalog (null id) are skipped. Quantities for
 * the same variant are added up, and variants are updated smallest id first, like
 * checkout, so two transactions touching the same variants lock them in the same order.
 */
export async function restockVariants(
  tx: Pick<Db, "update">,
  lines: readonly { variantId: number | null; quantity: number }[],
): Promise<void> {
  const restock = new Map<number, number>();
  for (const line of lines) {
    if (line.variantId !== null) {
      restock.set(line.variantId, (restock.get(line.variantId) ?? 0) + line.quantity);
    }
  }
  for (const [variantId, quantity] of [...restock].sort((a, b) => a[0] - b[0])) {
    await tx
      .update(variants)
      .set({ stock: sql`${variants.stock} + ${quantity}` })
      .where(eq(variants.id, variantId));
  }
}
