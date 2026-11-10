"use client";

import { captureException } from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";
import { LemonMark } from "@/components/brand/lemon-mark";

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
    if (!error.digest) captureException(error, { mechanism: { type: "nextjs.error-boundary", handled: true } });
  }, [error]);
  return (
    <div role="alert" className="container-page flex flex-col items-center py-20 text-center sm:py-28">
      <LemonMark size={56} />
      <h1 className="heading-serif mt-8 text-[40px] sm:text-[52px]">Something went wrong</h1>
      <p className="mt-4 max-w-md text-lead text-stone">
        That page didn&apos;t load. Nothing was changed. Please try again. If it keeps happening,{" "}
        <Link href="/contact" className="text-olive underline underline-offset-2 hover:text-olive-deep">contact us</Link>.
      </p>
      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <button type="button" onClick={() => retry()} className="btn-primary">
          Try again
        </button>
        <Link href="/collections/all" className="btn-secondary">
          Keep shopping
        </Link>
      </div>
      {error.digest ? (
        <p className="mt-8 text-small text-stone">Reference: {error.digest}</p>
      ) : null}
    </div>
  );
}
