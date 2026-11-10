"use client";

import { useActionState, useState } from "react";
import { cardClass, primaryButtonClass } from "@/components/admin/catalog/styles";
import { IDLE, type ActionState } from "@/lib/admin/catalog/parse";
import { reportBrowserError } from "@/lib/monitoring/browser-report";

/** The two test buttons on /admin/monitoring. Both are harmless: they only send one fake error each. */
export function MonitoringTestButtons({
  sendServerError,
  sentryOn,
}: {
  sendServerError: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  sentryOn: boolean;
}) {
  const [serverState, serverAction, serverPending] = useActionState(sendServerError, IDLE);
  const [browserSent, setBrowserSent] = useState(false);

  return (
    <div className="space-y-6">
      <section aria-labelledby="server-test-heading" className={cardClass}>
        <h2 id="server-test-heading" className="text-lg font-medium text-ink-900">
          Send a test server error
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-600">
          Makes the website report one pretend error from its server. This is what happens when something really
          breaks behind the scenes.
        </p>
        <form action={serverAction}>
          <button type="submit" disabled={serverPending} aria-busy={serverPending} className={primaryButtonClass}>
            {serverPending ? "Sending..." : "Send a test server error"}
          </button>
          {serverState.message ? (
            <p role="status" className="mt-3 text-sm font-medium text-green-800">
              {serverState.message}
            </p>
          ) : null}
        </form>
      </section>

      <section aria-labelledby="browser-test-heading" className={cardClass}>
        <h2 id="browser-test-heading" className="text-lg font-medium text-ink-900">
          Send a test browser error
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-600">
          Makes this page report one pretend error from your web browser. It travels a different way (through the
          site&apos;s own /pulse address), so this proves that route works.
        </p>
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => {
            reportBrowserError(new Error(`Monitoring test: browser error (safe to ignore) at ${new Date().toISOString()}`));
            setBrowserSent(true);
          }}
        >
          Send a test browser error
        </button>
        {browserSent ? (
          <p role="status" className="mt-3 text-sm font-medium text-green-800">
            {sentryOn
              ? "Sent. A Sentry issue should show up within a few minutes. Browser errors go to Sentry only, not to the AWS alarms."
              : "Nothing was sent, because Sentry is off on this stage."}
          </p>
        ) : null}
      </section>
    </div>
  );
}
