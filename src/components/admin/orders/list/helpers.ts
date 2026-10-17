// Pure helpers for the orders list (no server imports, so client components and tests can use them).
import { labelBlockedByCancelWindow } from "@/lib/orders/cancel-window";
import { canBuyLabel, type FulfillmentStatus, type PaymentStatus } from "@/lib/orders/status";

/** Why an order cannot get a label yet, as the shipping calculation reports it. */
export type ShippingProblem = "needs_splitting" | "missing_measurements" | "no_packages";

/** The short badge shown in the Package column for each problem. */
export const SHIPPING_PROBLEM_BADGES: Record<ShippingProblem, string> = {
  needs_splitting: "Needs splitting",
  missing_measurements: "Missing item size or weight",
  no_packages: "No package set up",
};

/** One row of the orders list, already formatted by the page. */
export type ListRow = {
  id: number;
  /** "MM-1496" */
  number: string;
  placed: string;
  customer: string;
  items: number;
  total: string;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  /** The shipping option the customer chose at checkout. */
  shipping: string | null;
  /** The package an admin chose for the order; null means "use the recommended one". */
  packagePresetId: number | null;
  /** The package a label would use (chosen one, else the recommended one); null when there is none. */
  packageName: string | null;
  /** The label weight, like "3 lb 9 oz"; null when it cannot be worked out. */
  weightLabel: string | null;
  /** The weight is the one typed from a scale, not calculated. */
  weightFromScale: boolean;
  /** Set while the order could still ship and the package or weight cannot be worked out. */
  problem: { kind: ShippingProblem; message: string } | null;
  hasLabel: boolean;
  needsAttention: boolean;
  /** "3:45 PM MDT" while the customer can still cancel for a full refund; null otherwise. */
  cancelableUntil: string | null;
  /** The customer canceled this order themselves. */
  canceledByCustomer: boolean;
};

export type PresetOption = { id: number; name: string; description: string };

export type Notice = { tone: "success" | "error"; headline: string; problems: string[] };

/** The packages and package-related facts a row can be edited with. */
export const canEditPackage = (row: Pick<ListRow, "fulfillmentStatus">) =>
  row.fulfillmentStatus === "unfulfilled" || row.fulfillmentStatus === "on_hold";

/**
 * Whether the buy-labels dialog may try this order, with a plain reason when not.
 * (The server checks again; this just keeps the confirmation list honest.)
 */
export function labelEligibility(
  row: Pick<ListRow, "paymentStatus" | "fulfillmentStatus" | "packageName" | "problem" | "cancelableUntil">,
): { ok: true } | { ok: false; reason: string } {
  const check = canBuyLabel(row);
  if (!check.ok) return check;
  if (row.cancelableUntil) return { ok: false, reason: labelBlockedByCancelWindow(row.cancelableUntil) };
  if (row.problem) return { ok: false, reason: row.problem.message };
  if (!row.packageName) {
    return { ok: false, reason: "No package size is set up yet. Add one on the Packages page." };
  }
  return { ok: true };
}

type Result = { orderId: number; ok: true } | { orderId: number; ok: false; error: string };

/** "8 updated, 2 skipped:" plus one "MM-1496: reason" line per skipped order. */
export function summarizeResults(
  results: readonly Result[],
  numberOf: (orderId: number) => string,
): Notice {
  const failed = results.filter((r): r is Extract<Result, { ok: false }> => !r.ok);
  const updated = results.length - failed.length;
  const parts = [`${updated} updated`];
  if (failed.length > 0) parts.push(`${failed.length} skipped`);
  return {
    tone: updated > 0 ? "success" : "error",
    headline: parts.join(", ") + (failed.length > 0 ? ":" : "."),
    problems: failed.map((r) => `${numberOf(r.orderId)}: ${r.error}`),
  };
}

/** Links to the printing pages (PDFs that open in a new tab). */
export function printUrl(kind: "labels" | "packing-slips", orderIds: readonly number[]): string {
  return `/admin/orders/print/${kind}?ids=${orderIds.join(",")}`;
}
