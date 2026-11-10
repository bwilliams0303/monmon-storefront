"use server";

import { ok, type ActionState } from "@/lib/admin/catalog/parse";
import { requireAdmin } from "@/lib/auth/dal";
import { reportError } from "@/lib/monitoring";

/**
 * "Send a test server error" on /admin/monitoring: writes one error report exactly like a real
 * server fault would (log line, which the CloudWatch alarm watches, plus Sentry when it is on).
 * The label carries no ids or personal data.
 */
export async function sendTestServerErrorAction(): Promise<ActionState> {
  await requireAdmin("/admin/monitoring");
  reportError(new Error("Monitoring test: server error (safe to ignore)"), { label: "Monitoring test" });
  return ok(
    "Sent. On the live site an alert email and a Sentry issue should arrive within about 5 minutes. On other stages only the log line is written unless Sentry is on.",
  );
}
