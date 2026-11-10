"use client";

import { captureException } from "@sentry/nextjs";
import { useEffect } from "react";

/**
 * Last resort: replaces the whole document when the root layout itself fails.
 * It cannot use the site's CSS or components, so styles are inline (brand hex
 * values: warm-white #fbf8f1, moss #49513f, stone #6b6550, olive #556037).
 * The server has already logged the error (src/instrumentation.ts) and sent
 * it to Sentry, so only digest-less (browser) errors are sent from here.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    if (!error.digest) captureException(error, { mechanism: { type: "nextjs.global-error", handled: true } });
  }, [error]);
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, Arial, Helvetica, sans-serif",
          color: "#49513f",
          background: "#fbf8f1",
        }}
      >
        <main style={{ maxWidth: "32rem", margin: "0 auto", padding: "4rem 1rem", textAlign: "center" }}>
          <title>Something went wrong</title>
          <h1
            style={{
              fontFamily: "'Cormorant Garamond', Georgia, 'Times New Roman', serif",
              fontWeight: 500,
              fontSize: "2.25rem",
              lineHeight: 1.25,
              color: "#556037",
            }}
          >
            Something went wrong
          </h1>
          <p style={{ color: "#6b6550" }}>
            The site hit an unexpected problem. Nothing was changed. Please try again.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              marginTop: "1.5rem",
              padding: "0.75rem 1.5rem",
              border: 0,
              borderRadius: "4px",
              background: "#556037",
              color: "#fbf8f1",
              fontSize: "0.875rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {error.digest ? (
            <p style={{ marginTop: "1.5rem", fontSize: "0.75rem", color: "#6b6550" }}>
              Reference: {error.digest}
            </p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
