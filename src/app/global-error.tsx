"use client";

/**
 * Last resort: replaces the whole document when the root layout itself fails.
 * It cannot use the site's CSS or components, so styles are inline (brand hex
 * values: cream-100 #f7f3ec, ink-900 #2f3527, ink-600 #55534a, sage-700 #5f6b4a).
 * The server has already logged the error (src/instrumentation.ts).
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, Arial, Helvetica, sans-serif",
          color: "#2f3527",
          background: "#f7f3ec",
        }}
      >
        <main style={{ maxWidth: "32rem", margin: "0 auto", padding: "4rem 1rem", textAlign: "center" }}>
          <title>Something went wrong</title>
          <h1
            style={{
              fontFamily: "Georgia, 'Times New Roman', serif",
              fontStyle: "italic",
              fontWeight: 400,
              fontSize: "2.25rem",
              lineHeight: 1.25,
              color: "#5f6b4a",
            }}
          >
            Something went wrong
          </h1>
          <p style={{ color: "#55534a" }}>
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
              background: "#5f6b4a",
              color: "#f7f3ec",
              fontSize: "0.875rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {error.digest ? (
            <p style={{ marginTop: "1.5rem", fontSize: "0.75rem", color: "#55534a" }}>
              Reference: {error.digest}
            </p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
