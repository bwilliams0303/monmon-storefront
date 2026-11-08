import "server-only";
import { and, asc, eq, gt, inArray, lte, sql, sum } from "drizzle-orm";
import type { CartLine } from "@/lib/cart/cookie";
import { splitFreeBandana, type BandanaRole } from "@/lib/cart/free-bandana";
import { getProductRoles } from "@/lib/cart/free-bandana-data";
import { getVariantAvailability } from "@/lib/catalog/availability";
import { discountCodes, products, stockHolds, variants, type Db } from "@/lib/db";
import type { DiscountKind } from "@/lib/db/schema";
import { MAX_HELD_UNITS_PER_CLIENT } from "@/lib/rate-limit/limits";
import { STORE_CONFIG } from "@/lib/store-config";
import type { CheckoutItem } from "./session-params";

export type StockProblem = {
  variantId: number;
  /** unavailable: variant or product gone/inactive; sold_out: none left; short: fewer than asked. */
  kind: "unavailable" | "sold_out" | "short";
  available: number;
};

export type ReserveResult =
  | {
      ok: true;
      holds: { id: number; variantId: number; quantity: number }[];
      /**
       * Names, prices and tax codes read inside the same transaction that took the holds. When the cart
       * earns the free bandana, one unit of it is its own $0 item (the rest of that variant is a second
       * item), so these can be more lines than holds; each variant's units still add up to its hold.
       */
      items: CheckoutItem[];
    }
  | { ok: false; problems: StockProblem[] }
  /** This client already holds too much stock (MAX_HELD_UNITS_PER_CLIENT). Nothing was held. */
  | { ok: false; problems: []; limited: true }
  /** Someone else's live checkout already holds this once-only use of the discount code. Nothing was held. */
  | { ok: false; problems: []; discountTaken: true };

/** The discount code a checkout wants to reserve along with its stock. */
export type DiscountReservation = {
  id: number;
  kind: DiscountKind;
  /** The signed-in customer (a promo code is once per account), or null for a guest. */
  customerId: number | null;
};

/** What one reservation is unique on: a promo code once per account, any other code once in total. */
function reservationKey({ id, kind, customerId }: DiscountReservation): string {
  return kind === "promo" ? `${id}:${customerId ?? "guest"}` : String(id);
}

/** Who is asking, so one client cannot hold the whole shop. Only an HMAC of the IP is kept. */
export type HoldClient = {
  keyHash: string;
  /** Admins can hold any amount (the owner testing a purchase). */
  exempt?: boolean;
};

/**
 * Holds stock for every cart line, all or nothing, in ONE transaction.
 *
 * The cart's variant rows are locked (`SELECT ... FOR UPDATE`) in ascending id
 * order so concurrent checkouts queue up per variant without deadlocking. With
 * the locks held, availability (on hand minus active unexpired holds) is
 * computed, and either one hold per line is inserted or nothing is.
 * On-hand stock is NOT changed here; payment does that (Phase 5).
 *
 * With `client`, each hold records the client's key hash, and the request is refused (`limited`) when
 * the client's active unexpired holds plus this cart would exceed MAX_HELD_UNITS_PER_CLIENT. That
 * check runs under a per-client advisory lock, so simultaneous requests from one client can't both
 * pass it.
 *
 * With `discount`, the checkout's once-only use of the code is reserved in the same transaction, on
 * the first hold row, so it is freed by every path that frees the hold (release, expiry, conversion).
 * The code's row is locked first, so two checkouts racing for one use queue up and the second is
 * refused (`discountTaken`). A reservation whose hold has lapsed but not yet been swept by the
 * per-minute job no longer counts: it is cleared here.
 */
export async function reserveStock(
  cart: readonly CartLine[],
  db: Db,
  client?: HoldClient,
  discount?: DiscountReservation,
): Promise<ReserveResult> {
  const ids = [...new Set(cart.map((line) => line.variantId))].sort((a, b) => a - b);
  if (ids.length === 0) return { ok: false, problems: [] };

  return db.transaction(async (tx) => {
    if (client && !client.exempt) {
      // Taken before the variant locks, in every call, so lock order is always client then variants.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`stock-hold:${client.keyHash}`}, 0))`);
      const [row] = await tx
        .select({ held: sum(stockHolds.quantity).mapWith(Number) })
        .from(stockHolds)
        .where(
          and(
            eq(stockHolds.clientKeyHash, client.keyHash),
            eq(stockHolds.status, "active"),
            gt(stockHolds.expiresAt, sql`now()`),
          ),
        );
      const requested = cart.reduce((total, line) => total + line.quantity, 0);
      if ((row?.held ?? 0) + requested > MAX_HELD_UNITS_PER_CLIENT) {
        return { ok: false as const, problems: [] as [], limited: true as const };
      }
    }

    await tx
      .select({ id: variants.id })
      .from(variants)
      .where(inArray(variants.id, ids))
      .orderBy(asc(variants.id))
      .for("update");

    const rows = await tx
      .select({
        id: variants.id,
        productId: variants.productId,
        size: variants.size,
        color: variants.color,
        priceCents: variants.priceCents,
        compareAtCents: variants.compareAtCents,
        productName: products.name,
        stripeTaxCode: products.stripeTaxCode,
      })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(
        and(
          inArray(variants.id, ids),
          eq(variants.active, true),
          eq(products.status, "active"),
        ),
      );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const availability = await getVariantAvailability(ids, tx);
    const roles = await getProductRoles(
      rows.map((row) => row.productId),
      tx,
    );

    const problems: StockProblem[] = [];
    const items: (CheckoutItem & { role: BandanaRole })[] = [];
    for (const line of cart) {
      const row = byId.get(line.variantId);
      if (!row) {
        problems.push({ variantId: line.variantId, kind: "unavailable", available: 0 });
        continue;
      }
      const available = availability.get(row.id) ?? 0;
      if (available <= 0) {
        problems.push({ variantId: row.id, kind: "sold_out", available: 0 });
      } else if (available < line.quantity) {
        problems.push({ variantId: row.id, kind: "short", available });
      } else {
        items.push({
          variantId: row.id,
          productName: row.productName,
          variantLabel: `${row.color} / ${row.size}`,
          unitPriceCents: row.priceCents,
          onSale: row.compareAtCents !== null,
          quantity: line.quantity,
          stripeTaxCode: row.stripeTaxCode,
          role: roles.get(row.productId) ?? "other",
        });
      }
    }
    if (problems.length > 0) return { ok: false as const, problems };

    const key = discount ? reservationKey(discount) : null;
    if (discount && key) {
      await tx.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.id, discount.id)).for("update");
      await tx
        .update(stockHolds)
        .set({ discountCodeId: null, discountReservationKey: null })
        .where(
          and(
            eq(stockHolds.discountCodeId, discount.id),
            eq(stockHolds.status, "active"),
            lte(stockHolds.expiresAt, sql`now()`),
          ),
        );
      const [taken] = await tx
        .select({ id: stockHolds.id })
        .from(stockHolds)
        .where(and(eq(stockHolds.discountReservationKey, key), eq(stockHolds.status, "active")))
        .limit(1);
      if (taken) return { ok: false as const, problems: [] as [], discountTaken: true as const };
    }

    const holds = await tx
      .insert(stockHolds)
      .values(
        items.map((item, index) => ({
          // One row carries the reservation (the unique index allows only one per key).
          ...(discount && key && index === 0
            ? { discountCodeId: discount.id, discountReservationKey: key }
            : {}),
          variantId: item.variantId,
          quantity: item.quantity,
          status: "active" as const,
          clientKeyHash: client?.keyHash ?? null,
          expiresAt: sql`now() + make_interval(mins => ${STORE_CONFIG.holdMinutes})`,
        })),
      )
      .returning({
        id: stockHolds.id,
        variantId: stockHolds.variantId,
        quantity: stockHolds.quantity,
      });
    // Holds above are for whole cart lines; only the Stripe items split off the free bandana.
    return { ok: true as const, holds, items: splitFreeBandana(items) };
  });
}

/** Records which Checkout Session the holds belong to. */
export async function stampHolds(
  holdIds: readonly number[],
  stripeCheckoutSessionId: string,
  db: Db,
): Promise<void> {
  if (holdIds.length === 0) return;
  await db
    .update(stockHolds)
    .set({ stripeCheckoutSessionId })
    .where(inArray(stockHolds.id, [...holdIds]));
}

/** Frees held stock immediately. Only touches holds that are still active. */
export async function releaseHoldsByIds(
  holdIds: readonly number[],
  db: Db,
): Promise<void> {
  if (holdIds.length === 0) return;
  await db
    .update(stockHolds)
    .set({ status: "released" })
    .where(and(inArray(stockHolds.id, [...holdIds]), eq(stockHolds.status, "active")));
}

export async function releaseHoldsBySession(
  stripeCheckoutSessionId: string,
  db: Db,
): Promise<void> {
  await db
    .update(stockHolds)
    .set({ status: "released" })
    .where(
      and(
        eq(stockHolds.stripeCheckoutSessionId, stripeCheckoutSessionId),
        eq(stockHolds.status, "active"),
      ),
    );
}
