// Plain-language state of a one-time code, for the admin list (no server-only imports, so tests can use it).
import type { DiscountCode } from "@/lib/db/schema";

export type OneTimeState =
  | { kind: "waiting" }
  | { kind: "active" }
  | { kind: "used"; orderId: number }
  | { kind: "expired" }
  | { kind: "off"; reason: string | null }
  | { kind: "setting-up" };

type StateInput = Pick<
  DiscountCode,
  "active" | "activatesAt" | "expiresAt" | "deactivatedReason" | "stripePromotionCodeId"
>;

/** What an admin should read for a one-time code. `usedOnOrderId` is the order that used it, if any. */
export function oneTimeState(row: StateInput, usedOnOrderId: number | null, now: Date): OneTimeState {
  if (usedOnOrderId !== null) return { kind: "used", orderId: usedOnOrderId };
  if (row.deactivatedReason) return { kind: "off", reason: row.deactivatedReason };
  if (!row.stripePromotionCodeId) return { kind: "setting-up" };
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return { kind: "expired" };
  if (row.active) return { kind: "active" };
  if (row.activatesAt) return { kind: "waiting" };
  return { kind: "off", reason: null };
}

/** The code can still be turned off (it hasn't been used, expired or switched off already). */
export function canTurnOff(state: OneTimeState): boolean {
  return state.kind === "waiting" || state.kind === "active" || state.kind === "setting-up";
}
