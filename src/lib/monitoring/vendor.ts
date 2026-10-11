import type { ErrorReport } from "./report";

/**
 * VENDOR PLUG-IN POINT (the only one).
 *
 * Every error report is already written to stderr as one JSON line (CloudWatch
 * collects it). To also send reports to a vendor such as Sentry later, add the
 * SDK as a dependency and forward the report here. The report is already
 * redacted, so it is safe to send as is. Do not throw; return quickly.
 *
 * Nothing is wired up today on purpose: no vendor, no new dependency, no cost.
 */
export function forwardToVendor(report: ErrorReport): void {
  void report;
}
