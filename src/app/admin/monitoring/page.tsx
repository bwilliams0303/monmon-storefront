import type { Metadata } from "next";
import { MonitoringTestButtons } from "@/components/admin/monitoring/test-buttons";
import { sendTestServerErrorAction } from "@/lib/admin/monitoring/actions";
import { requireAdmin } from "@/lib/auth/dal";
import { sentryDsn } from "@/lib/monitoring/sentry-options";

export const metadata: Metadata = { title: "Monitoring test" };

export default async function AdminMonitoringPage() {
  await requireAdmin("/admin/monitoring");
  const sentryOn = Boolean(sentryDsn(process.env.SENTRY_DSN));

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="heading-serif text-3xl">Monitoring test</h1>
        <p className="mt-2 text-ink-600">
          Use these buttons to check that the alarms work. They do nothing harmful: each one sends a single pretend
          error, and nothing about customers or orders changes. You can use them on any stage, including the live
          site.
        </p>
        <p role="status" className="mt-3 text-sm font-medium text-ink-900">
          {sentryOn
            ? "Sentry is on for this stage."
            : "Sentry is off for this stage (no DSN is set), so only the log line is written here and nothing is sent to Sentry."}
        </p>
      </div>
      <MonitoringTestButtons sendServerError={sendTestServerErrorAction} sentryOn={sentryOn} />
    </div>
  );
}
