"use client";

import Link from "next/link";
import { LemonMark } from "@/components/brand/lemon-mark";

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
    <div role="alert" className="flex flex-col items-center py-16 text-center">
      <LemonMark size={56} />
      <h1 className="heading-serif mt-6 text-4xl">Something went wrong</h1>
      <p className="mt-3 text-ink-600">
        That page didn&apos;t load. Nothing was changed. Please try again.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <button type="button" onClick={() => retry()} className="btn-primary">
          Try again
        </button>
        <Link href="/collections/all" className="btn-secondary">
          Keep shopping
        </Link>
      </div>
      {error.digest ? (
        <p className="mt-6 text-xs text-ink-600">Reference: {error.digest}</p>
      ) : null}
    </div>
  );
}
