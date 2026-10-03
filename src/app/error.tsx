"use client";

import Link from "next/link";

/**
 * Shown inside the site header and footer when a page throws. The server has
 * already logged the error (src/instrumentation.ts); the digest below is the
 * same value in that log line, so support can find it.
 */
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div role="alert" className="py-16 text-center">
      <h1 className="text-2xl font-semibold text-neutral-900">Something went wrong</h1>
      <p className="mt-2 text-neutral-700">
        That page didn&apos;t load. Nothing was changed. Please try again.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          Try again
        </button>
        <Link
          href="/collections/all"
          className="rounded-md border border-neutral-400 bg-white px-6 py-3 text-sm font-medium text-neutral-900 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          Keep shopping
        </Link>
      </div>
      {error.digest ? (
        <p className="mt-6 text-xs text-neutral-600">Reference: {error.digest}</p>
      ) : null}
    </div>
  );
}
