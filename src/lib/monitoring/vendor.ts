import { captureException, flush, getClient, withScope } from "@sentry/core";
import { isNextControlFlow } from "./noise";
import type { ErrorReport } from "./report";

/**
 * VENDOR PLUG-IN POINT (the only one): Sentry.
 *
 * Every error report is already written to stderr as one JSON line (CloudWatch collects it). The
 * same, already redacted report is sent to Sentry here, so both places see identical data.
 *
 * It imports only `@sentry/core`, which works in plain Node and holds no state of its own: it uses
 * whichever client the runtime initialised (src/sentry.server.config.ts for Next, src/jobs/sentry.ts
 * for the cron Lambda). Nothing initialised (no DSN) means every call below is a no-op. This file is
 * used by the cron Lambda (bundled outside Next), so it must not import "server-only" or "@/" paths.
 *
 * Nothing here throws, and nothing waits: the send is queued and flushed in the background.
 */

const FLUSH_TIMEOUT_MS = 2000;

type WaitUntil = (task: Promise<unknown>) => void;

/**
 * The deployed site runs under OpenNext on Lambda, which publishes a per-request `waitUntil` under
 * this symbol (the one Next's `after()` uses) and keeps the invocation alive until those tasks
 * finish. Outside a request (cron, local `next dev`) there is none.
 */
function requestWaitUntil(): WaitUntil | undefined {
  const holder = (globalThis as Record<symbol, unknown>)[Symbol.for("@next/request-context")] as
    | { get?: () => { waitUntil?: WaitUntil } | undefined }
    | undefined;
  return holder?.get?.()?.waitUntil;
}

/** Sends pending events now. Safe to call anywhere; resolves even if Sentry is slow or broken. */
export async function flushVendor(timeoutMs: number = FLUSH_TIMEOUT_MS): Promise<void> {
  try {
    await flush(timeoutMs);
  } catch {
    // Nothing safer to do with a failure of the reporter.
  }
}

function tagValue(value: string | null): string | undefined {
  return value ? value.slice(0, 200) : undefined;
}

export function forwardToVendor(report: ErrorReport): void {
  try {
    if (!getClient()?.getDsn()) return;
    // redirect() and notFound() are thrown by design; they stay in the log but are not Sentry issues.
    if (isNextControlFlow(report.digest, report.message, report.name)) return;

    // Rebuild an Error from the redacted fields so Sentry parses the stack frames itself.
    const error = new Error(report.message);
    error.name = report.name ?? "Error";
    error.stack = report.stack ?? `${error.name}: ${report.message}`;

    withScope((scope) => {
      scope.setTags({
        path: tagValue(report.path),
        method: tagValue(report.method),
        routeType: tagValue(report.routeType),
        routePath: tagValue(report.routePath),
        digest: tagValue(report.digest),
      });
      captureException(error, { mechanism: { type: "monmon.report-error", handled: true } });
    });

    // Lambda freezes once the response is done, so ask the platform to wait for the send.
    requestWaitUntil()?.(flushVendor());
  } catch {
    // Reporting must never break the request that is already failing.
  }
}
