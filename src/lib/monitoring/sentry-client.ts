import {
  BrowserClient,
  dedupeIntegration,
  defaultStackParser,
  eventFiltersIntegration,
  globalHandlersIntegration,
  httpContextIntegration,
  linkedErrorsIntegration,
  makeFetchTransport,
  normalizeStringifyValue,
} from "@sentry/browser";
import {
  captureException,
  getIntegrationsToSetup,
  initAndBind,
  setNormalizeStringifier,
  stackParserFromStackParserOptions,
  type ErrorEvent,
  type EventHint,
} from "@sentry/core";
import { DENY_URLS, dropClientEvent, IGNORE_ERRORS } from "./noise";
import { commonSentryOptions, type SentryInput } from "./sentry-options";
import { scrubEvent } from "./scrub";

/** Same-site route that forwards browser events to Sentry (src/app/pulse/route.ts). A neutral name: ad blockers block "sentry" and "monitoring". */
export const TUNNEL_PATH = "/pulse";

/**
 * Browser options: the shared privacy settings plus the noise filters. No traces, no breadcrumb
 * recorders, no sessions, no replay, no feedback widget.
 */
export function clientSentryOptions(input: SentryInput) {
  return {
    ...commonSentryOptions(input),
    tunnel: TUNNEL_PATH,
    ignoreErrors: IGNORE_ERRORS,
    denyUrls: DENY_URLS,
    // One small envelope per error is plenty: no session pings or client reports through the tunnel.
    sendClientReports: false,
    // Only these: unhandled errors and rejections, error chains, de-duplication and the
    // ignoreErrors / denyUrls filters. (Sessions would post to the tunnel on every page view.)
    integrations: [
      eventFiltersIntegration(),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
      httpContextIntegration(),
    ],
    beforeSend: (event: ErrorEvent, hint?: EventHint) => {
      const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
      return dropClientEvent(event, hint, userAgent) ? null : scrubEvent(event);
    },
  };
}

/**
 * Starts the browser SDK. This is what `Sentry.init` does, minus its built-in default integration
 * list (breadcrumbs, console, sessions, API wrappers), which the bundler could not otherwise drop:
 * it keeps about 20 KB gzipped out of every page.
 */
export function startBrowserSentry(input: SentryInput) {
  const options = clientSentryOptions(input);
  setNormalizeStringifier(normalizeStringifyValue);
  return initAndBind(BrowserClient, {
    ...options,
    integrations: getIntegrationsToSetup({ integrations: options.integrations, defaultIntegrations: false }),
    stackParser: stackParserFromStackParserOptions(defaultStackParser),
    transport: makeFetchTransport,
  });
}

/** Sends one error (from the page's own listeners or a React error boundary). */
export function captureBrowserError(error: unknown): void {
  captureException(error, { mechanism: { type: "monmon.browser", handled: false } });
}
