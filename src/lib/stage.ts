// Stage-aware key rules. Free of `server-only` so the hold-expiry Lambda
// (src/jobs/expire-holds.ts) can share them with `src/lib/env.ts`.
import { z } from "zod";

/** Which deployment this is. SST sets it from `$app.stage`; unset means local development. */
export const appStageSchema = z
  .enum(["development", "staging", "production"])
  .default("development");

export type AppStage = z.infer<typeof appStageSchema>;

/** Key prefix each secret must have in a given stage: live keys only in production. */
export function requiredPrefix(stage: AppStage, kind: "stripe" | "shippo"): string {
  const live = stage === "production";
  if (kind === "stripe") return live ? "sk_live_" : "sk_test_";
  return live ? "shippo_live_" : "shippo_test_";
}

/** Adds a Zod issue on `variable` when `value` does not have the prefix required for `stage`. */
export function checkKeyForStage(
  ctx: z.RefinementCtx,
  stage: AppStage,
  kind: "stripe" | "shippo",
  variable: string,
  value: string | undefined,
): void {
  const prefix = requiredPrefix(stage, kind);
  if (!value || value.startsWith(prefix)) return; // missing is reported by the field itself
  ctx.addIssue({
    code: "custom",
    path: [variable],
    message: `must start with ${prefix} when APP_STAGE is ${stage} (${stage === "production" ? "live" : "test"} mode only)`,
  });
}
