import type { Instrumentation } from "next";
import { reportError } from "@/lib/monitoring/report";
import { flushVendor } from "@/lib/monitoring/vendor";
import { loadSecrets } from "@/lib/secrets/load";

/**
 * Starts Sentry in the Node.js server before the first request (no-op without SENTRY_DSN). Next 16
 * runs the proxy on Node.js too, and the app has no Edge routes, so there is no Edge setup.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Never throws: the proxy loads secrets again on each request (so a failure retries) and
    // refuses requests while they are missing.
    let secretsError: unknown;
    try {
      await loadSecrets();
    } catch (error) {
      secretsError = error;
    }
    await import("./sentry.server.config");
    if (secretsError) reportError(secretsError, { label: "Secrets failed to load at startup" });
  }
}

/**
 * Called by Next for every server error (rendering, route handlers, server
 * actions, proxy). Request headers are deliberately not read: they carry
 * cookies and the Authorization header.
 *
 * `reportError` writes the log line and sends the same redacted report to Sentry; Sentry's own
 * `captureRequestError` is not used, or every error would arrive twice. Next awaits this function,
 * so the flush keeps the Lambda alive until the event is sent.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  reportError(error, {
    path: request.path,
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
  });
  await flushVendor();
};
