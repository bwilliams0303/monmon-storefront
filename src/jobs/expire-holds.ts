// Runs in its own Lambda (see infra/cron.ts), NOT inside Next.js. Do not import
// anything that imports "server-only" (it throws outside Next's server bundle):
// no "@/lib/db" (index), "@/lib/env", "@/lib/stripe", or "@/lib/checkout/holds".
// Relative imports keep the Lambda bundle independent of the tsconfig alias.
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";
import type { Db } from "../lib/db"; // type only: erased, so "server-only" is never loaded
import { releaseHoldsBySession } from "../lib/checkout/hold-release.ts";
import { createPool } from "../lib/db/connect";
import { loadSecrets } from "../lib/secrets/load.ts";
import { activateDueCodes, type ActivateResult, type OneTimeStripe } from "../lib/discounts/one-time";
import * as schema from "../lib/db/schema";
import { stockHolds } from "../lib/db/schema";
import { redactText, reportError } from "../lib/monitoring";
import { flushVendor } from "../lib/monitoring/vendor";
import { createKlaviyoClient, type NewsletterClient } from "../lib/newsletter/klaviyo";
import { processOutbox, type OutboxResult } from "../lib/newsletter/outbox";
import { appStageSchema, checkKeyForStage, paymentsTestModeSchema, type AppStage } from "../lib/stage";
import { cleanupDeadRows, type CleanupResult } from "./cleanup";
import { checkPaidWithoutOrder, type PaidSessionsStripe, type PaidWithoutOrderResult } from "./paid-without-order";
import { isFirstRunOfHour } from "./schedule.ts";
import { finishCronCheckIn, initCronSentry, startCronCheckIn } from "./sentry";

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
  /** Sessions that could not be processed this run; they are retried next run. */
  failed: string[];
  /** Lapsed sessions left for the next run because this run's time budget was used up. */
  deferred: number;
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
  /** Epoch ms. Once passed, no new session is started; the rest are picked up by the next run. */
  deadline?: number;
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

  const result: ExpireHoldsResult = { released: [], completed: [], failed: [], deferred: 0 };
  for (const [index, { sessionId }] of lapsed.entries()) {
    if (!sessionId) continue;
    if (deps.deadline !== undefined && Date.now() >= deps.deadline) {
      result.deferred = lapsed.length - index;
      break;
    }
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
      await releaseHoldsBySession(sessionId, db);
      result.released.push(sessionId);
    } catch (error) {
      reportError(error, { label: `Could not expire checkout session ${sessionId}` });
      result.failed.push(sessionId);
    }
  }
  return result;
}

/** Same Stripe key rule as src/lib/env.ts: live keys (sk_live_ or rk_live_) only in production without PAYMENTS_TEST_MODE. */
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
  /** Paid Checkout Sessions with no order. "skipped" only without a stage. */
  paidWithoutOrder: PaidWithoutOrderResult | { error: string } | "skipped";
  /** Newsletter requests Klaviyo had not accepted yet. "skipped" when no Klaviyo key is configured. */
  retryNewsletter: OutboxResult | { error: string } | "skipped";
  /** Dead rows deleted. "skipped" except in the first run of each hour. */
  cleanup: CleanupResult | { error: string } | "skipped";
};

const errorText = (error: unknown) => redactText(error instanceof Error ? error.message : String(error));

/**
 * How much of the Lambda's time the steps may use: the timeout (infra/cron.ts) minus a margin for
 * connecting, a Stripe call already under way when time runs out, and logging. Used when the Lambda
 * context doesn't say how much time is left (running from a laptop).
 */
export const DEFAULT_BUDGET_MS = 40_000;
export const SAFETY_MARGIN_MS = 10_000;

/**
 * Where each step must stop starting new work, as a share of the budget. Expiring holds is the
 * slow step (up to 3 Stripe calls a session), so it gets almost half; the later steps get their own slices,
 * and a step that finishes early leaves its slack to the next one.
 */
export const STEP_DEADLINE_SHARE = {
  expireHolds: 0.45,
  activateCodes: 0.6,
  paidWithoutOrder: 0.75,
  retryNewsletter: 0.9,
  cleanup: 1,
};

/**
 * Everything the scheduled job does (every JOB_INTERVAL_MINUTES = 15 minutes; the function keeps
 * its old name), in order: expire lapsed checkout holds, switch on discount codes whose start time
 * has passed (thank-you codes start when the customer's cancel window ends), look for paid Checkout
 * Sessions that have no order (the webhook did not deliver; see paid-without-order.ts), retry
 * newsletter requests Klaviyo had not accepted, and, in the first run of each hour, delete dead rows. Each step runs even if another threw, so a Stripe problem in one never stops the others.
 * Returns what each step did; a step that threw reports its error instead.
 *
 * Each step has a deadline inside `budgetMs`: past it, it stops starting new work and leaves the rest
 * for the next run, so a backlog of Stripe sessions can't starve the steps after it.
 */
export async function runMinuteJob(deps: {
  db: Db;
  stripe: ExpireStripe & OneTimeStripe & PaidSessionsStripe;
  /** This deployment's stage: which Checkout Sessions are ours. Without it the paid-without-order step is skipped. */
  stage?: AppStage;
  /** Null or missing when there is no Klaviyo key (local development). */
  newsletter?: NewsletterClient | null;
  /** Milliseconds all the steps may take together. Default: DEFAULT_BUDGET_MS. */
  budgetMs?: number;
  /** The current time (tests set it); the cleanup runs when this is the first run of the hour. */
  now?: Date;
}): Promise<MinuteJobResult> {
  const startedAt = Date.now();
  const budgetMs = deps.budgetMs ?? DEFAULT_BUDGET_MS;
  const deadline = (step: keyof typeof STEP_DEADLINE_SHARE) =>
    startedAt + budgetMs * STEP_DEADLINE_SHARE[step];
  const now = deps.now ?? new Date();

  const result: MinuteJobResult = {
    expireHolds: { error: "not run" },
    activateCodes: { error: "not run" },
    paidWithoutOrder: "skipped",
    retryNewsletter: "skipped",
    cleanup: "skipped",
  };
  /** Runs one step; a throw is reported and becomes that step's `{ error }` result. */
  const runStep = async <T>(label: string, fn: () => Promise<T>): Promise<T | { error: string }> => {
    try {
      return await fn();
    } catch (error) {
      reportError(error, { label });
      return { error: errorText(error) };
    }
  };

  result.expireHolds = await runStep("Expiring lapsed holds failed", () =>
    expireLapsedHolds({ ...deps, deadline: deadline("expireHolds") }),
  );
  result.activateCodes = await runStep("Switching on due discount codes failed", () =>
    activateDueCodes(deps, now, deadline("activateCodes")),
  );
  if (deps.stage) {
    const stage = deps.stage;
    result.paidWithoutOrder = await runStep("Checking for paid sessions without an order failed", () =>
      checkPaidWithoutOrder({
        db: deps.db,
        stripe: deps.stripe,
        stage,
        now,
        deadline: deadline("paidWithoutOrder"),
      }),
    );
  }
  const newsletter = deps.newsletter;
  if (newsletter) {
    result.retryNewsletter = await runStep("Retrying newsletter requests failed", () =>
      processOutbox(deps.db, newsletter, deadline("retryNewsletter")),
    );
  }
  if (isFirstRunOfHour(now) && Date.now() < deadline("cleanup")) {
    result.cleanup = await runStep("Cleaning up dead rows failed", () => cleanupDeadRows(deps.db, now));
  }
  return result;
}

/**
 * The cron's Stripe client: a short timeout so one slow call can't outlast the Lambda (the default
 * is 80 seconds), and no automatic retry, because the next run is the retry (JOB_INTERVAL_MINUTES from now). A retry would double
 * the worst case of a call (budget.test.ts works out that it must stay inside the Lambda's margin).
 */
export const CRON_STRIPE_OPTIONS = { maxNetworkRetries: 0, timeout: 8_000 } as const;

/** The part of the Lambda context the job uses. */
type LambdaContext = { getRemainingTimeInMillis?: () => number };

/**
 * Lambda entry point, invoked every 15 minutes (JOB_INTERVAL_MINUTES) by EventBridge Scheduler. Throws after all steps have run if
 * any failed, so the failure shows up in the Lambda's error metrics.
 */
export async function handler(_event?: unknown, context?: LambdaContext): Promise<MinuteJobResult> {
  initCronSentry();
  const checkIn = startCronCheckIn();
  let ok = false;
  try {
    const result = await runHandler(context);
    ok = true;
    return result;
  } catch (error) {
    // The step failures below were already reported one by one; this catches everything else
    // (bad configuration, no database connection, a crash outside the steps).
    if (!(error instanceof StepsFailedError)) reportError(error, { label: "Per-minute job crashed" });
    throw error;
  } finally {
    // Sentry's cron monitor: any step failure or crash is "error" (a missing order found by the
    // paid-without-order check is a finding, not a failure, so it still counts as "ok").
    finishCronCheckIn(checkIn, ok);
    // Lambda freezes the process once the handler returns: send pending Sentry events first.
    await flushVendor();
  }
}

/** True when any step reported its own failure (its result is `{ error }`). */
export function stepsFailed(result: MinuteJobResult): boolean {
  return Object.values(result).some(
    (step) => typeof step === "object" && step !== null && "error" in step,
  );
}

/** Thrown after every step ran, when at least one reported its own failure. */
class StepsFailedError extends Error {}

async function runHandler(context?: LambdaContext): Promise<MinuteJobResult> {
  await loadSecrets();
  const config = jobEnv.parse(process.env);
  const pool = createPool(config.DATABASE_URL);
  try {
    const db = drizzle({ client: pool, schema });
    const stripe = new Stripe(config.STRIPE_SECRET_KEY, CRON_STRIPE_OPTIONS);
    const newsletter =
      config.KLAVIYO_PRIVATE_KEY && config.KLAVIYO_LIST_ID
        ? createKlaviyoClient({ apiKey: config.KLAVIYO_PRIVATE_KEY, listId: config.KLAVIYO_LIST_ID })
        : null;
    const remaining = context?.getRemainingTimeInMillis?.();
    const budgetMs = remaining === undefined ? undefined : Math.max(remaining - SAFETY_MARGIN_MS, 0);
    const result = await runMinuteJob({ db, stripe, stage: config.APP_STAGE, newsletter, budgetMs });
    console.info(JSON.stringify({ job: "minute", ...result }));
    if (stepsFailed(result)) {
      throw new StepsFailedError("A step of the per-minute job failed (see the log above)");
    }
    return result;
  } finally {
    await pool.end();
  }
}
