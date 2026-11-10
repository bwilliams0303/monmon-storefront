// The safety net for the worst silent failure: a customer paid in Stripe but no order exists here
// (the webhook is misconfigured, rejected for a wrong secret, or never delivered). Part of the
// per-minute job (src/jobs/expire-holds.ts). It only DETECTS and reports; it never creates orders.
// Same import rules as that file: no "server-only" modules, no "@/" aliases, relative imports only.
import { inArray } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "../lib/db"; // type only: erased, so "server-only" is never loaded
import { orders } from "../lib/db/schema";
import { reportError } from "../lib/monitoring";
import type { AppStage } from "../lib/stage";
import { STORE_CONFIG } from "../lib/store-config";

/** The slice of a Checkout Session this check reads. A real `Stripe.Checkout.Session` fits it. */
export type PaidCheckoutSession = {
  id: string;
  /** Epoch seconds when the session was CREATED (not when it was paid). */
  created: number;
  payment_status: string;
  metadata?: Record<string, string> | null;
  /** Expanded by the list call below; its charge's `created` is the moment the customer paid. */
  payment_intent?: string | { latest_charge?: string | { created: number } | null } | null;
};

/** The one Stripe call used, narrowed so tests can fake it. */
export type PaidSessionsStripe = {
  checkout: {
    sessions: {
      list(params: Stripe.Checkout.SessionListParams): Promise<{ data: PaidCheckoutSession[]; has_more: boolean }>;
    };
  };
};

export type PaidWithoutOrderResult = {
  /** Paid sessions of this stage that were looked at. */
  checked: number;
  /** Sessions reported this run as newly detected (no order, paid 5 to 10 minutes ago). */
  reported: string[];
  /** Hourly run only: how many paid sessions from the last 48 hours still have no order. Null otherwise. */
  stillMissing: number | null;
  /** True when Stripe had more sessions than the page cap or the deadline came first, so some were not looked at. */
  incomplete: boolean;
};

const MINUTE_MS = 60_000;
/** The webhook normally lands within seconds, and Stripe retries a failure within minutes: wait this long. */
export const GRACE_MINUTES = 5;
/** How wide each 5-minute run's window is. Runs are 5 minutes apart, so the windows tile with no gap or overlap. */
export const WINDOW_MINUTES = 5;
/** The hourly summary looks this far back. */
export const SUMMARY_HOURS = 48;
/** Most session ids named in the hourly summary report. */
export const SUMMARY_MAX_IDS = 10;
/**
 * A session is listed by its CREATION time, but is paid up to this long after it (the cron expires a
 * session once its stock hold lapses, so normally only holdMinutes). Looking this far back before the
 * window still catches sessions paid late because the cron was down for a while.
 */
const CREATED_LOOKBACK_MS = 60 * MINUTE_MS;
/**
 * Used only when Stripe's answer carries no charge time: the latest the session can have been paid
 * (the hold time plus the cron's minute-by-minute lag), counted from its creation. A late bound is
 * the safe one: the check then waits longer rather than alerting before the webhook had its chance.
 */
const UNKNOWN_PAYMENT_DELAY_MS = (STORE_CONFIG.holdMinutes + 3) * MINUTE_MS;
const PAGE_SIZE = 100;
/** Most pages (of PAGE_SIZE) read per run: bounds the Stripe calls and time. 500 sessions in about 1 hour is far above this store. */
export const MAX_PAGES = 5;

/**
 * When the customer paid, in epoch ms: the latest charge's creation time when Stripe returned it,
 * else the safe late bound from the session's creation time (see UNKNOWN_PAYMENT_DELAY_MS).
 */
export function paidAtMs(session: PaidCheckoutSession): number {
  const intent = session.payment_intent;
  const charge = typeof intent === "object" && intent !== null ? intent.latest_charge : null;
  if (typeof charge === "object" && charge !== null && Number.isFinite(charge.created)) {
    return charge.created * 1000;
  }
  return session.created * 1000 + UNKNOWN_PAYMENT_DELAY_MS;
}

/** Same rule as `inspectSession` (src/lib/orders/session.ts): a session of this stage that is paid. */
function isOursAndPaid(session: PaidCheckoutSession, stage: AppStage): boolean {
  return (
    session.payment_status === "paid" &&
    session.metadata?.holdIds !== undefined &&
    session.metadata?.stage === stage
  );
}

/**
 * Which paid sessions have no order, and which of them to say something about. Call it every minute;
 * it does nothing unless the minute is divisible by 5.
 *
 * Decision, using the job's clock rounded DOWN to the minute (`t`) so a late-starting Lambda cannot
 * shift anything. A paid session of this stage whose payment time `p` is known:
 * - `p` newer than t - 5 min: too recent, the webhook may still be on its way. Silent.
 * - t - 10 min < p <= t - 5 min and no order: report it, one `reportError` per session. Runs are
 *   exactly 5 minutes apart, so each session falls in exactly one run's window: reported once, not
 *   every 5 minutes. Worst case from payment to the first alert is just under 10 minutes plus the
 *   run itself (about 10 minutes; up to about 28 if Stripe did not return the charge time and the
 *   bound is used). If a run is skipped (the Lambda did not fire), its window is not re-reported;
 *   those sessions appear in the next hourly summary (at most about 1 hour later).
 * - Minute 0 of each hour: also list every session with no order paid at least 10 minutes ago and
 *   within 48 hours, in ONE report (up to SUMMARY_MAX_IDS ids and the total). This repeats a
 *   still-missing session once an hour, for 48 hours, then it is forgotten. This run's own
 *   newly detected sessions are in their own reports, not repeated in the summary.
 *
 * Stripe cost: one `checkout.sessions.list` call per page of 100 sessions: 1 call for a normal
 * 5-minute run, up to MAX_PAGES for the hourly one. Database cost: one query per run.
 *
 * Throws on a Stripe or database failure (a failure of the check itself); the caller records it as a
 * step failure. Finding a missing order is NOT a failure: the report is the alarm.
 */
export async function checkPaidWithoutOrder(deps: {
  db: Db;
  stripe: PaidSessionsStripe;
  stage: AppStage;
  /** The current time. */
  now: Date;
  /** Epoch ms; no new page is fetched after it (the result is then `incomplete`). */
  deadline?: number;
}): Promise<PaidWithoutOrderResult | "skipped"> {
  const { db, stripe, stage } = deps;
  const t = Math.floor(deps.now.getTime() / MINUTE_MS) * MINUTE_MS;
  const minute = new Date(t).getUTCMinutes();
  if (minute % WINDOW_MINUTES !== 0) return "skipped";
  const hourly = minute === 0;

  const windowEnd = t - GRACE_MINUTES * MINUTE_MS;
  const windowStart = windowEnd - WINDOW_MINUTES * MINUTE_MS;
  const oldest = hourly ? t - SUMMARY_HOURS * 60 * MINUTE_MS : windowStart;

  const sessions: PaidCheckoutSession[] = [];
  let incomplete = false;
  let startingAfter: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES || (deps.deadline !== undefined && Date.now() >= deps.deadline)) {
      incomplete = true;
      break;
    }
    const list = await stripe.checkout.sessions.list({
      status: "complete",
      created: { gte: Math.floor((oldest - CREATED_LOOKBACK_MS) / 1000) },
      limit: PAGE_SIZE,
      expand: ["data.payment_intent.latest_charge"],
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    sessions.push(...list.data);
    if (!list.has_more || list.data.length === 0) break;
    startingAfter = list.data[list.data.length - 1].id;
  }

  const candidates = sessions
    .filter((session) => isOursAndPaid(session, stage))
    .map((session) => ({ id: session.id, paidAt: paidAtMs(session) }))
    // The 5-minute run owns (windowStart, windowEnd]; the previous run owned everything up to windowStart.
    .filter(({ paidAt }) => paidAt <= windowEnd && (hourly ? paidAt >= oldest : paidAt > windowStart));

  const result: PaidWithoutOrderResult = {
    checked: sessions.filter((session) => isOursAndPaid(session, stage)).length,
    reported: [],
    stillMissing: hourly ? 0 : null,
    incomplete,
  };
  if (candidates.length === 0) return result;

  const have = new Set(
    (
      await db
        .select({ id: orders.stripeCheckoutSessionId })
        .from(orders)
        .where(inArray(orders.stripeCheckoutSessionId, candidates.map((c) => c.id)))
    ).map((row) => row.id),
  );
  const missing = candidates.filter((c) => !have.has(c.id));

  const older: string[] = [];
  for (const { id, paidAt } of missing) {
    if (paidAt > windowStart) {
      const minutesAgo = Math.round((t - paidAt) / MINUTE_MS);
      reportError(new Error(`Paid checkout session ${id} has no order (paid about ${minutesAgo} minutes ago)`), {
        label: "Paid in Stripe but no order",
      });
      result.reported.push(id);
    } else {
      older.push(id);
    }
  }

  if (hourly) {
    result.stillMissing = older.length;
    if (older.length > 0) {
      const shown = older.slice(0, SUMMARY_MAX_IDS).join(", ");
      const more = older.length > SUMMARY_MAX_IDS ? ` and ${older.length - SUMMARY_MAX_IDS} more` : "";
      reportError(
        new Error(
          `${older.length} paid checkout session(s) from the last ${SUMMARY_HOURS} hours still have no order: ${shown}${more}`,
        ),
        { label: "Paid in Stripe but no order (hourly summary)" },
      );
    }
  }
  return result;
}
