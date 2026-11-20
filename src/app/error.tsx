"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportBrowserError } from "@/lib/monitoring/browser-report";

/**
 * Shown inside the site header and footer when a page throws. The server has
 * already logged the error (src/instrumentation.ts); the digest below is the
 * same value in that log line, so support can find it.
 *
 * Errors with a digest came from the server, which already sent them to Sentry; only errors thrown
 * in the browser (no digest) are sent from here, so nothing counts twice against the free quota.
 */
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    if (!error.digest) reportBrowserError(error);
  }, [error]);
  return (
    <section role="alert" className="bg-olive-deep text-on-olive">
      <div className="container-page py-20 sm:py-28">
        <h1 className="max-w-3xl break-words font-display text-[clamp(2.75rem,1.7rem+4.6vw,5.25rem)] font-medium leading-[1] tracking-[-0.01em] text-on-olive">
          Something went wrong
        </h1>
        <p className="mt-5 max-w-xl text-lead text-on-olive-muted">
          That page didn&apos;t load. Nothing was changed. Please try again. If it keeps happening,{" "}
          <Link href="/contact" className="focus-night underline underline-offset-4 hover:text-on-olive">
            contact us
          </Link>
          .
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
          <button type="button" onClick={() => retry()} className="btn-lemon">
            Try again
          </button>
          <Link
            href="/collections/all"
            className="focus-night inline-flex min-h-11 items-center text-on-olive underline underline-offset-4 hover:text-on-olive-muted"
          >
            Shop the prints
          </Link>
        </div>
        {error.digest ? <p className="mt-8 text-small text-on-olive-muted">Reference: {error.digest}</p> : null}
      </div>
    </section>
  );
}
