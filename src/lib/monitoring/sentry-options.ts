import type { Breadcrumb, ErrorEvent, TransactionEvent } from "@sentry/core";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/**
 * Settings shared by every runtime that talks to Sentry (Next server, browser, cron Lambda).
 * Sentry is off unless a real DSN is configured; see sentryDsn().
 */

type Stage = "development" | "staging" | "production";

/**
 * Share of requests that get a performance trace (server only; the browser sends no traces).
 * The one place to change it. Errors are never sampled. Zero keeps spans off where nobody looks.
 */
export const TRACES_SAMPLE_RATE: Record<Stage, number> = {
  development: 0,
  staging: 0,
  production: 0.05,
};

/** Few breadcrumbs: they are the main way noise and personal data creep into an event. */
export const MAX_BREADCRUMBS = 20;

// https only, except a local stand-in for Sentry (http://key@localhost:port/1) for trying it on a laptop.
const DSN_SHAPE =
  /^(?:https:\/\/[A-Za-z0-9]+(?::[A-Za-z0-9]+)?@[A-Za-z0-9.-]+|http:\/\/[A-Za-z0-9]+@(?:localhost|127\.0\.0\.1))(?::\d+)?\/\d+$/;

/** The DSN, or undefined when unset, blank, a placeholder or malformed. Undefined means Sentry stays off. */
export function sentryDsn(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value && DSN_SHAPE.test(value) ? value : undefined;
}

export function sentryStage(raw: string | undefined): Stage {
  return raw === "staging" || raw === "production" ? raw : "development";
}

export type SentryInput = { dsn: string; stage: Stage; release: string | undefined };
type CommonInput = SentryInput;

/** Options every runtime shares: identity, privacy and the scrubbing hooks. */
export function commonSentryOptions({ dsn, stage, release }: CommonInput) {
  return {
    dsn,
    environment: stage,
    release: release || undefined,
    // No IP, no cookies, no user. Nothing identifies a shopper.
    sendDefaultPii: false,
    maxBreadcrumbs: MAX_BREADCRUMBS,
    beforeSend: (event: ErrorEvent) => scrubEvent(event),
    beforeSendTransaction: (event: TransactionEvent) => scrubEvent(event),
    beforeBreadcrumb: (crumb: Breadcrumb) => scrubBreadcrumb(crumb),
  };
}

/** Server and cron: errors plus a few traces on production. */
export function serverSentryOptions(input: CommonInput) {
  const rate = TRACES_SAMPLE_RATE[input.stage];
  return {
    ...commonSentryOptions(input),
    // No rate at all (not 0) turns tracing off, so no spans are even created.
    tracesSampleRate: rate > 0 ? rate : undefined,
    // Console breadcrumbs repeat every log line, including the full JSON error report.
    integrations: <T extends { name: string }>(defaults: T[]) =>
      defaults.filter((integration) => integration.name !== "Console"),
  };
}
