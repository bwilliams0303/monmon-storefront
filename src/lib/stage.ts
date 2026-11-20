// Stage-aware key rules and the store-closed switch. Free of `server-only` so the hold-expiry
// Lambda (src/jobs/expire-holds.ts) can share them with `src/lib/env.ts`.
import { z } from "zod";

/** Which deployment this is. SST sets it from `$app.stage`; unset means local development. */
export const appStageSchema = z
  .enum(["development", "staging", "production"])
  .default("development");

export type AppStage = z.infer<typeof appStageSchema>;

/**
 * "true" when production runs on Stripe/Shippo TEST keys. SST sets it from
 * `productionUsesTestKeys` in infra/payments.ts. Only production reads it for the key rules;
 * development and staging always use test keys. Anything other than "true"/"false" is rejected
 * at startup so a typo can't silently choose live mode.
 */
export const paymentsTestModeSchema = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

/**
 * Key prefixes each secret may have: live keys only in production, unless it is on test keys.
 * Stripe has two kinds of secret key and both are accepted in the matching mode: standard (`sk_`)
 * and restricted (`rk_`). The dashboard's "Full access, except sensitive operations" option makes
 * an `rk_` key, which is what production should use: it cannot move money out of the account.
 */
export function acceptedPrefixes(
  stage: AppStage,
  kind: "stripe" | "shippo",
  paymentsTestMode = false,
): string[] {
  const mode = stage === "production" && !paymentsTestMode ? "live" : "test";
  if (kind === "stripe") return [`sk_${mode}_`, `rk_${mode}_`];
  return [`shippo_${mode}_`];
}

/** Adds a Zod issue on `variable` when `value` has none of the prefixes accepted for `stage`. */
export function checkKeyForStage(
  ctx: z.RefinementCtx,
  stage: AppStage,
  kind: "stripe" | "shippo",
  variable: string,
  value: string | undefined,
  paymentsTestMode = false,
): void {
  const prefixes = acceptedPrefixes(stage, kind, paymentsTestMode);
  if (!value || prefixes.some((prefix) => value.startsWith(prefix))) return; // missing is reported by the field itself
  let when: string;
  if (stage !== "production") when = `APP_STAGE is ${stage} (test mode only)`;
  else if (paymentsTestMode) when = "APP_STAGE is production and PAYMENTS_TEST_MODE is true (test mode only)";
  else when = "APP_STAGE is production (live mode only; PAYMENTS_TEST_MODE is not true)";
  ctx.addIssue({ code: "custom", path: [variable], message: `must start with ${prefixes.join(" or ")} when ${when}` });
}

type EnvSource = Record<string, string | undefined>;

/**
 * Checkout is closed to the public: shoppers can browse and fill a cart, but no stock hold or
 * Stripe session may be created for them (admins are let through by checkoutAllowedFor in
 * src/lib/checkout/access.ts). Closed when any of these hold:
 * - STORE_CLOSED=true. SST sets it on production while `productionCheckoutOpen` is false
 *   (infra/store.ts); development honours it too so it can be tried on a laptop.
 * - PAYMENTS_TEST_MODE=true: production on Stripe sandbox keys is always closed, as a safety.
 * Staging is never closed, and an unrecognised APP_STAGE fails closed.
 * Reads process.env directly so pages can call it without the full server env being valid.
 */
export function isStoreClosed(source: EnvSource = process.env): boolean {
  const stage = appStageSchema.safeParse(source.APP_STAGE);
  if (!stage.success) return true;
  if (stage.data === "staging") return false;
  return source.STORE_CLOSED === "true" || source.PAYMENTS_TEST_MODE === "true";
}

/** Everything but production is kept out of search engines (staging is a public URL). */
export function isIndexable(source: EnvSource = process.env): boolean {
  return source.APP_STAGE === "production";
}
