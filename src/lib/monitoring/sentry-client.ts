import type { ErrorEvent, EventHint } from "@sentry/core";
import { DENY_URLS, dropClientEvent, IGNORE_ERRORS } from "./noise";
import { commonSentryOptions } from "./sentry-options";
import { scrubEvent } from "./scrub";

/** Same-site route that forwards browser events to Sentry (src/app/pulse/route.ts). A neutral name: ad blockers block "sentry" and "monitoring". */
export const TUNNEL_PATH = "/pulse";

/** Browser options: the shared privacy settings plus the noise filters. No traces, no replay, no feedback widget. */
export function clientSentryOptions(input: Parameters<typeof commonSentryOptions>[0]) {
  return {
    ...commonSentryOptions(input),
    tunnel: TUNNEL_PATH,
    ignoreErrors: IGNORE_ERRORS,
    denyUrls: DENY_URLS,
    // One small envelope per error is plenty: no session pings or client reports through the tunnel.
    sendClientReports: false,
    integrations: <T extends { name: string }>(defaults: T[]) =>
      defaults.filter((integration) => integration.name !== "BrowserSession"),
    beforeSend: (event: ErrorEvent, hint?: EventHint) => {
      const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
      return dropClientEvent(event, hint, userAgent) ? null : scrubEvent(event);
    },
  };
}
