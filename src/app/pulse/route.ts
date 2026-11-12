import { createSentryTunnelRoute } from "@sentry/nextjs/tunnel";
import { getDb } from "@/lib/db";
import { logSecurityEvent } from "@/lib/monitoring";
import { sentryDsn } from "@/lib/monitoring/sentry-options";
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/rate-limit/client-ip";

// POST handlers are never cached and this runs on the Node.js runtime (the default).

/**
 * The browser's way to Sentry. The CSP only lets pages connect to this site, so the browser SDK
 * (src/instrumentation-client.ts, `tunnel: "/pulse"`) posts its events here and this forwards them.
 * A neutral name on purpose: ad blockers block anything called sentry or monitoring.
 *
 * Open to anyone, so it is locked down: only envelopes for our own DSN are forwarded (the SDK's
 * handler checks the DSN inside the envelope; no cookies, IP address or referer go on), bodies over
 * MAX_BODY_BYTES (or without a content-length) are refused, and each IP gets TUNNEL_LIMIT sends per
 * window. Without a DSN the route does not exist as far as callers can tell.
 */
const MAX_BODY_BYTES = 100_000;

/** A page with a render loop can send several events; a real visitor rarely sends one. Per IP. */
const TUNNEL_LIMIT: RateLimitRule = { limit: 30, windowSeconds: 10 * 60 };

export async function POST(request: Request) {
  const dsn = sentryDsn(process.env.SENTRY_DSN);
  if (!dsn) return new Response(null, { status: 404 });

  // Refuse before the limiter and Sentry's handler unless the caller states a usable length: a missing
  // or non-numeric header used to read as 0 and slip past the cap.
  const declared = request.headers.get("content-length")?.trim() ?? "";
  const length = /^\d+$/.test(declared) ? Number(declared) : 0;
  if (length < 1) return new Response(null, { status: 411 });
  if (length > MAX_BODY_BYTES) return new Response(null, { status: 413 });

  try {
    const ip = await getClientIp();
    const result = await consumeRateLimit(getDb(), `pulse:${ip}`, TUNNEL_LIMIT);
    if (!result.allowed) {
      return new Response(null, { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } });
    }
  } catch {
    // The limiter needs the database. If it is down, still pass the event on: that is when we most want it.
    logSecurityEvent({ event: "rate_limit_unavailable", reason: "pulse" });
  }

  // The SDK's handler would pass on the visitor's IP (x-forwarded-for), referer and origin. Hand it a
  // copy of the request that carries only what it needs: the body, its length and the browser name.
  const headers = new Headers();
  for (const name of ["content-type", "content-length", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const init: RequestInit & { duplex: "half" } = { method: "POST", headers, body: request.body, duplex: "half" };
  const clean = new Request(request.url, init);
  return createSentryTunnelRoute({ allowedDsns: [dsn] }).POST(clean);
}
