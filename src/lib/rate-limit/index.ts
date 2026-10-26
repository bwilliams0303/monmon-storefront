import "server-only";
import { createHmac } from "node:crypto";
import { and, count, gt, lt, min, sql } from "drizzle-orm";
import { rateLimitHits, type Db } from "@/lib/db";
import { env } from "@/lib/env";
import { logSecurityEvent, reportError } from "@/lib/monitoring";

export type RateLimitRule = {
  /** How many attempts are allowed inside the window. */
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

type Options = {
  /** HMAC key for the stored hash. Defaults to PASSWORD_RESET_SECRET (already a required 32+ char secret). */
  secret?: string;
  now?: Date;
};

/** Rows older than this can never matter (the longest window is an hour). */
const RETENTION_SECONDS = 24 * 60 * 60;
/** About 1 call in 50 sweeps old rows, so the table stays small without a cron job. */
const CLEANUP_PROBABILITY = 0.02;

/** What is stored: an HMAC of the key, so raw IPs and emails never reach the table. */
export function hashRateLimitKey(key: string, secret: string): string {
  return createHmac("sha256", secret).update(`rate-limit:${key}`).digest("hex");
}

/** The limit's name: the key up to its first ":" ("checkout:203.0.113.9" is "checkout"). Never the rest of the key. */
function limitName(key: string): string {
  const name = key.split(":")[0];
  return /^[a-z][a-z0-9-]{0,39}$/.test(name) ? name : "unknown";
}

/**
 * Records one attempt for `key` and says whether it is allowed. Lambda has no shared memory, so the
 * counter lives in Postgres. The count and the insert run in one transaction under a per-key advisory
 * lock, so concurrent calls for the same key queue up and can never exceed `limit`. A blocked attempt
 * is not recorded, so hammering a limited endpoint does not extend the lockout.
 */
export async function consumeRateLimit(
  db: Db,
  key: string,
  rule: RateLimitRule,
  options: Options = {},
): Promise<RateLimitResult> {
  const now = options.now ?? new Date();
  const hashed = hashRateLimitKey(key, options.secret ?? env().PASSWORD_RESET_SECRET);
  const windowStart = new Date(now.getTime() - rule.windowSeconds * 1000);

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${hashed}, 0))`);
    const [row] = await tx
      .select({ hits: count(), oldest: min(rateLimitHits.createdAt) })
      .from(rateLimitHits)
      .where(and(sql`${rateLimitHits.key} = ${hashed}`, gt(rateLimitHits.createdAt, windowStart)));

    if (row.hits >= rule.limit) {
      const oldest = row.oldest ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest.getTime() + rule.windowSeconds * 1000 - now.getTime()) / 1000),
      );
      return { allowed: false, retryAfterSeconds } as const;
    }
    await tx.insert(rateLimitHits).values({ key: hashed, createdAt: now });
    return { allowed: true } as const;
  });

  if (!result.allowed) {
    // The limit's name and a short hash of the key (so repeats from one client line up), never the key itself.
    logSecurityEvent({ event: "rate_limited", reason: limitName(key), clientHash: hashed });
  }

  if (Math.random() < CLEANUP_PROBABILITY) {
    const cutoff = new Date(now.getTime() - RETENTION_SECONDS * 1000);
    await db
      .delete(rateLimitHits)
      .where(lt(rateLimitHits.createdAt, cutoff))
      .catch((error) => reportError(error, { label: "[rate-limit] cleanup failed" }));
  }
  return result;
}

/** "5 minutes" style wording for the retry hint in user-facing messages. */
export function waitText(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? "a minute" : `${minutes} minutes`;
}
