import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getVariantAvailability, type Queryable } from "@/lib/catalog/availability";
import { imagesForColor } from "@/lib/catalog/selection";
import type { CatalogImage, CatalogVariant } from "@/lib/catalog/types";
import { getDb, images, products, variants } from "@/lib/db";
import type { DiscountLine } from "@/lib/discounts/sale";
import type { CartLine } from "./cookie";
import { eligibleQuantity, freeBandanaIndex, type BandanaRole, type RuleLine } from "./free-bandana";
import { getProductRoles } from "./free-bandana-data";

/**
 * The variant if it can be bought at all (active variant on an active product),
 * with the units available right now. Null otherwise.
 */
export async function getBuyableVariant(
  variantId: number,
  db: Queryable = getDb(),
): Promise<{ id: number; available: number } | null> {
  const [row] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(
      and(
        eq(variants.id, variantId),
        eq(variants.active, true),
        eq(products.status, "active"),
      ),
    )
    .limit(1);
  if (!row) return null;
  const availability = await getVariantAvailability([row.id], db);
  return { id: row.id, available: availability.get(row.id) ?? 0 };
}

/**
 * - ok: can be bought as asked
 * - short: fewer units available than the cart asks for (but at least one)
 * - sold_out: no units available
 * - unavailable: the variant or product no longer exists or is inactive
 */
export type CartLineStatus = "ok" | "short" | "sold_out" | "unavailable";

export type CartLineDetail = {
  variantId: number;
  /** Quantity in the cart. */
  quantity: number;
  status: CartLineStatus;
  /** Units a shopper can buy right now; 0 when unavailable. */
  available: number;
  /** Null when status is "unavailable". */
  productName: string | null;
  productSlug: string | null;
  variantLabel: string | null;
  unitPriceCents: number;
  /** The crossed-out original price when the item is on sale; null otherwise. */
  compareAtCents: number | null;
  /** 1 when one unit of this line is the free bandana (see free-bandana.ts); otherwise 0. */
  freeUnits: 0 | 1;
  /** What the line costs: every unit at the unit price, except a free one. */
  lineTotalCents: number;
  image: CatalogImage | null;
  /** What this item is for the free bandana offer. */
  role: BandanaRole;
};

/**
 * The cart as discount codes see it: what each line costs and whether it is on sale. A line that
 * costs nothing (a lone free bandana) is left out: there is nothing for a code to take off it.
 */
export function cartDiscountLines(lines: readonly CartLineDetail[]): DiscountLine[] {
  return lines
    .filter((line) => line.status !== "unavailable" && line.lineTotalCents > 0)
    .map((line) => ({ totalCents: line.lineTotalCents, onSale: line.compareAtCents !== null }));
}

/** The cart lines as the free bandana rules see them: only units that can really be bought count. */
export function cartRuleLines(lines: readonly CartLineDetail[]): RuleLine[] {
  return lines.map((line) => ({
    role: line.role,
    unitPriceCents: line.unitPriceCents,
    quantity: eligibleQuantity(line.quantity, line.available),
  }));
}

export type CartDetail = {
  lines: CartLineDetail[];
  /** Sum of line totals at current prices (unavailable lines count as 0). */
  subtotalCents: number;
  /** True when every line is "ok" (and there is at least one). */
  canCheckout: boolean;
};

/** Everything the cart page shows, always from the database (never from the cookie). */
export async function getCartDetail(
  cart: readonly CartLine[],
  db: Queryable = getDb(),
): Promise<CartDetail> {
  if (cart.length === 0) return { lines: [], subtotalCents: 0, canCheckout: false };

  const ids = cart.map((l) => l.variantId);
  const rows = await db
    .select({
      id: variants.id,
      productId: variants.productId,
      size: variants.size,
      color: variants.color,
      priceCents: variants.priceCents,
      compareAtCents: variants.compareAtCents,
      productName: products.name,
      productSlug: products.slug,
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
  const byId = new Map(rows.map((r) => [r.id, r]));
  const productIds = [...new Set(rows.map((r) => r.productId))];

  const [availability, roles, imageRows, siblingRows] = await Promise.all([
    getVariantAvailability(rows.map((r) => r.id), db),
    getProductRoles(productIds, db),
    productIds.length
      ? db
          .select({
            id: images.id,
            productId: images.productId,
            variantId: images.variantId,
            alt: images.alt,
            url400: images.url400,
            url800: images.url800,
            url1600: images.url1600,
            width: images.width,
            height: images.height,
          })
          .from(images)
          .where(inArray(images.productId, productIds))
          .orderBy(asc(images.position), asc(images.id))
      : [],
    productIds.length
      ? db
          .select({
            id: variants.id,
            productId: variants.productId,
            color: variants.color,
          })
          .from(variants)
          .where(inArray(variants.productId, productIds))
      : [],
  ]);

  const lines: CartLineDetail[] = cart.map((line) => {
    const row = byId.get(line.variantId);
    if (!row) {
      return {
        variantId: line.variantId,
        quantity: line.quantity,
        status: "unavailable",
        available: 0,
        productName: null,
        productSlug: null,
        variantLabel: null,
        unitPriceCents: 0,
        compareAtCents: null,
        freeUnits: 0,
        lineTotalCents: 0,
        image: null,
        role: "other",
      };
    }
    const available = availability.get(row.id) ?? 0;
    const status: CartLineStatus =
      available <= 0 ? "sold_out" : available < line.quantity ? "short" : "ok";

    const productImages: CatalogImage[] = imageRows
      .filter((i) => i.productId === row.productId)
      .map((i) => ({
        id: i.id,
        variantId: i.variantId,
        alt: i.alt,
        url400: i.url400,
        url800: i.url800,
        url1600: i.url1600,
        width: i.width,
        height: i.height,
      }));
    // imagesForColor only reads id and color of the variants it is given.
    const siblings = siblingRows
      .filter((v) => v.productId === row.productId)
      .map((v) => ({ id: v.id, color: v.color }) as CatalogVariant);

    return {
      variantId: row.id,
      quantity: line.quantity,
      status,
      available,
      productName: row.productName,
      productSlug: row.productSlug,
      variantLabel: `${row.color} / ${row.size}`,
      unitPriceCents: row.priceCents,
      compareAtCents: row.compareAtCents,
      freeUnits: 0,
      lineTotalCents: row.priceCents * line.quantity,
      image: imagesForColor(productImages, siblings, row.color)[0] ?? null,
      role: roles.get(row.productId) ?? "other",
    };
  });

  // The free bandana: one unit of one line costs nothing (rules in free-bandana.ts). Units that
  // can't be bought right now (sold out, or short) don't count toward the sets.
  const free = freeBandanaIndex(cartRuleLines(lines));
  if (free !== null) {
    lines[free].freeUnits = 1;
    lines[free].lineTotalCents = lines[free].unitPriceCents * (lines[free].quantity - 1);
  }

  return {
    lines,
    subtotalCents: lines.reduce((sum, l) => sum + l.lineTotalCents, 0),
    canCheckout: lines.every((l) => l.status === "ok"),
  };
}
