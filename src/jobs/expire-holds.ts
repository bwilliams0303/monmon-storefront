// Runs in its own Lambda (see infra/cron.ts), NOT inside Next.js. Do not import
// anything that imports "server-only" (it throws outside Next's server bundle):
// no "@/lib/db" (index), "@/lib/env", "@/lib/stripe", or "@/lib/checkout/holds".
// Relative imports keep the Lambda bundle independent of the tsconfig alias.
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";
import type { Db } from "../lib/db"; // type only: erased, so "server-only" is never loaded
import { createPool } from "../lib/db/connect";
import { activateDueCodes, type ActivateResult, type OneTimeStripe } from "../lib/discounts/one-time";
import * as schema from "../lib/db/schema";
import { stockHolds } from "../lib/db/schema";
import { redactText, reportError } from "../lib/monitoring";
import { createKlaviyoClient, type NewsletterClient } from "../lib/newsletter/klaviyo";
import { processOutbox, type OutboxResult } from "../lib/newsletter/outbox";
import { appStageSchema, checkKeyForStage, paymentsTestModeSchema } from "../lib/stage";

/** The slice of the Stripe client the job uses (easy to fake in tests). */
export type ExpireStripe = {
  checkout: {
    sessions: Pick<Stripe.Checkout.SessionResource, "retrieve" | "expire">;
  };
};

export type ExpireHoldsResult = {
  /** Sessions we expired at Stripe (or found already expired) and whose holds were released. */
  released: string[];
  /** Sessions that completed (payment webhook owns them); their holds were left alone. */
  completed: string[];
  /** Sessions that could not be processed this run; they are retried next minute. */
  failed: string[];
};

/** Most sessions handled per run, so one run stays well inside the Lambda timeout. */
const BATCH_SIZE = 50;

/**
 * Stripe cannot expire a Checkout Session sooner than 30 minutes, but stock is
 * held for 15. This finds sessions whose holds have lapsed and, for each one
 * that is still open, expires it at Stripe so it can no longer be paid, then
 * marks its holds released. A session that has already completed is left alone:
 * the `checkout.session.completed` webhook converts or releases its holds.
 */
export async function expireLapsedHolds(deps: {
  db: Db;
  stripe: ExpireStripe;
}): Promise<ExpireHoldsResult> {
  const { db, stripe } = deps;
  const lapsed = await db
    .selectDistinct({ sessionId: stockHolds.stripeCheckoutSessionId })
    .from(stockHolds)
    .where(
      and(
        eq(stockHolds.status, "active"),
        lte(stockHolds.expiresAt, sql`now()`),
        isNotNull(stockHolds.stripeCheckoutSessionId),
      ),
    )
    .limit(BATCH_SIZE);

  const result: ExpireHoldsResult = { released: [], completed: [], failed: [] };
  for (const { sessionId } of lapsed) {
    if (!sessionId) continue;
    try {
      let session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.status === "open") {
        try {
          await stripe.checkout.sessions.expire(sessionId);
        } catch (error) {
          // The shopper may have paid between our two calls; look again before giving up.
          session = await stripe.checkout.sessions.retrieve(sessionId);
          if (session.status === "open") throw error;
        }
      }
      if (session.status === "complete") {
        result.completed.push(sessionId);
        continue;
      }
      await db
        .update(stockHolds)
        .set({ status: "released" })
        .where(
          and(eq(stockHolds.stripeCheckoutSessionId, sessionId), eq(stockHolds.status, "active")),
        );
      result.released.push(sessionId);
    } catch (error) {
      reportError(error, { label: `Could not expire checkout session ${sessionId}` });
      result.failed.push(sessionId);
    }
  }
  return result;
}

/** Same Stripe key rule as src/lib/env.ts: sk_live_ only in production without PAYMENTS_TEST_MODE. */
export const jobEnv = z
  .object({
    APP_STAGE: appStageSchema,
    PAYMENTS_TEST_MODE: paymentsTestModeSchema,
    DATABASE_URL: z.string().min(1),
    STRIPE_SECRET_KEY: z.string().min(1),
    // Newsletter retries (src/lib/newsletter/outbox.ts). Blank or missing: that step is skipped.
    KLAVIYO_PRIVATE_KEY: z.string().optional(),
    KLAVIYO_LIST_ID: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    checkKeyForStage(
      ctx,
      value.APP_STAGE,
      "stripe",
      "STRIPE_SECRET_KEY",
      value.STRIPE_SECRET_KEY,
      value.PAYMENTS_TEST_MODE,
    );
  });

export type MinuteJobResult = {
  expireHolds: ExpireHoldsResult | { error: string };
  activateCodes: ActivateResult | { error: string };
  /** Newsletter requests Klaviyo had not accepted yet. "skipped" when no Klaviyo key is configured. */
  retryNewsletter: OutboxResult | { error: string } | "skipped";
};

const errorText = (error: unknown) => redactText(error instanceof Error ? error.message : String(error));

/**
 * Everything the per-minute job does, in order: expire lapsed checkout holds, switch on
 * discount codes whose start time has passed (thank-you codes start when the customer's cancel
 * window ends), then retry newsletter requests Klaviyo had not accepted. Each step runs even if the other threw, so a Stripe problem in one never stops
 * the other. Returns what each step did; a step that threw reports its error instead.
 */
export async function runMinuteJob(deps: {
  db: Db;
  stripe: ExpireStripe & OneTimeStripe;
  /** Null or missing when there is no Klaviyo key (local development). */
  newsletter?: NewsletterClient | null;
}): Promise<MinuteJobResult> {
  const result: MinuteJobResult = {
    expireHolds: { error: "not run" },
    activateCodes: { error: "not run" },
    retryNewsletter: "skipped",
  };
  try {
    result.expireHolds = await expireLapsedHolds(deps);
  } catch (error) {
    reportError(error, { label: "Expiring lapsed holds failed" });
    result.expireHolds = { error: errorText(error) };
  }
  try {
    result.activateCodes = await activateDueCodes(deps);
  } catch (error) {
    reportError(error, { label: "Switching on due discount codes failed" });
    result.activateCodes = { error: errorText(error) };
  }
  if (deps.newsletter) {
    try {
      result.retryNewsletter = await processOutbox(deps.db, deps.newsletter);
    } catch (error) {
      reportError(error, { label: "Retrying newsletter requests failed" });
      result.retryNewsletter = { error: errorText(error) };
    }
  }
  return result;
}

/**
 * Lambda entry point, invoked every minute by EventBridge. Throws after both steps have run if
 * either failed, so the failure shows up in the Lambda's error metrics.
 */
export async function handler(): Promise<MinuteJobResult> {
  const config = jobEnv.parse(process.env);
  const pool = createPool(config.DATABASE_URL);
  try {
    const db = drizzle({ client: pool, schema });
    const stripe = new Stripe(config.STRIPE_SECRET_KEY, { maxNetworkRetries: 2 });
    const newsletter =
      config.KLAVIYO_PRIVATE_KEY && config.KLAVIYO_LIST_ID
        ? createKlaviyoClient({ apiKey: config.KLAVIYO_PRIVATE_KEY, listId: config.KLAVIYO_LIST_ID })
        : null;
    const result = await runMinuteJob({ db, stripe, newsletter });
    console.info(JSON.stringify({ job: "minute", ...result }));
    if (
      "error" in result.expireHolds ||
      "error" in result.activateCodes ||
      (typeof result.retryNewsletter === "object" && "error" in result.retryNewsletter)
    ) {
      throw new Error("A step of the per-minute job failed (see the log above)");
    }
    return result;
  } finally {
    await pool.end();
  }
}
