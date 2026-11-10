import { BOT_USER_AGENT, DENY_URLS, isIgnoredMessage } from "./noise";
import type { SentryInput } from "./sentry-options";

/**
 * The browser side of error reporting, kept tiny on purpose. The Sentry SDK is about 30 KB
 * gzipped, which no visitor should download for an error that almost never happens. So the SDK
 * lives in its own chunk (sentry-client.ts) that is fetched only when the first reportable error
 * happens. Until then this file (a few hundred bytes of listeners and filters) is all that runs.
 *
 * The cost: an error thrown before the chunk arrives is queued, not lost, but if the visitor is
 * offline when it happens the report is lost. That is fine for a storefront.
 */

type Config = SentryInput;
type SentryClientModule = typeof import("./sentry-client");

let config: Config | undefined;
let loading: Promise<SentryClientModule> | undefined;

/** Worth sending to Sentry at all? Drops non-errors, extension scripts and known browser noise before any download. */
export function isReportable(error: unknown, sourceUrl?: string): error is Error {
  if (!(error instanceof Error)) return false;
  if (sourceUrl && DENY_URLS.some((rule) => rule.test(sourceUrl))) return false;
  return !isIgnoredMessage(`${error.name}: ${error.message}`) && !isIgnoredMessage(error.message);
}

function load(): Promise<SentryClientModule> {
  loading ??= import("./sentry-client").then((module) => {
    if (config) module.startBrowserSentry(config);
    stopListening();
    return module;
  });
  return loading;
}

/** Sends an error (for example from a React error boundary). Does nothing until configureBrowserSentry has run, so it is safe with no DSN. */
export function reportBrowserError(error: unknown, sourceUrl?: string): void {
  if (!config || !isReportable(error, sourceUrl)) return;
  load()
    .then((module) => module.captureBrowserError(error))
    .catch(() => {
      // A failed download (offline, blocked) must never become another error.
    });
}

function onError(event: ErrorEvent) {
  reportBrowserError(event.error, event.filename);
}

function onRejection(event: PromiseRejectionEvent) {
  reportBrowserError(event.reason);
}

function stopListening() {
  window.removeEventListener("error", onError);
  window.removeEventListener("unhandledrejection", onRejection);
}

/** Turns browser error reporting on. Call once, as early as possible (src/instrumentation-client.ts). */
export function configureBrowserSentry(input: Config): void {
  if (typeof window === "undefined" || config || BOT_USER_AGENT.test(navigator.userAgent)) return;
  config = input;
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
}
