import "server-only";
import { headers } from "next/headers";

/**
 * How many proxies in front of the app append to `x-forwarded-for` and are trusted.
 *
 * Production runs behind CloudFront (SST's Nextjs origin request policy forwards all viewer headers,
 * including a client-supplied `x-forwarded-for`). CloudFront APPENDS the address it saw the TCP
 * connection from to whatever the client sent, so the client can only ever forge entries on the LEFT.
 * The trustworthy entry is therefore counted from the RIGHT, never the first one. With one trusted hop
 * (CloudFront) it is the last entry. If the Lambda Function URL in front of the server function also
 * appends the edge address, set CLIENT_IP_TRUSTED_HOPS=2. Check this after the first real deploy:
 * send a request with a fake `x-forwarded-for` and see which entry the limiter keys on.
 *
 * Outside production (local dev, tests) there is no proxy, so the leftmost entry or `x-real-ip` is
 * used if present (handy for trying the limits by hand) and everything else shares the key "local".
 * In production a request with no usable header shares the key "unknown" (fails closed, not open).
 */
const DEFAULT_TRUSTED_HOPS = 1;

type HeaderReader = { get(name: string): string | null };

function trustedHops(): number {
  const parsed = Number.parseInt(process.env.CLIENT_IP_TRUSTED_HOPS ?? "", 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : DEFAULT_TRUSTED_HOPS;
}

/** Plausible IPv4 / IPv6 text only, so a garbage header can never become a key. */
function cleanIp(raw: string | null | undefined): string | undefined {
  const value = raw?.trim().replace(/^\[|\](:\d+)?$/g, "");
  if (!value || value.length > 45) return undefined;
  return /^[0-9a-fA-F:.]+$/.test(value) ? value.toLowerCase() : undefined;
}

export function parseClientIp(
  reader: HeaderReader,
  options: { production: boolean; hops?: number },
): string {
  const entries = (reader.get("x-forwarded-for") ?? "").split(",");
  if (options.production) {
    const hops = options.hops ?? DEFAULT_TRUSTED_HOPS;
    return cleanIp(entries[entries.length - hops]) ?? "unknown";
  }
  return cleanIp(entries[0]) ?? cleanIp(reader.get("x-real-ip")) ?? "local";
}

/** The caller's IP for rate limiting. Only call from a server action or route handler. */
export async function getClientIp(): Promise<string> {
  return parseClientIp(await headers(), {
    production: process.env.NODE_ENV === "production",
    hops: trustedHops(),
  });
}
