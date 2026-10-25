import "server-only";
import { headers } from "next/headers";
import { CLIENT_IP_HEADER } from "@/lib/origin-lock";

/**
 * Deployed (ORIGIN_VERIFY_SECRET is set, infra/web.ts): the CloudFront function in front of the site
 * writes the address it saw into `x-monmon-client-ip`, overwriting anything the visitor sent
 * (infra/edge.ts), and src/proxy.ts has already refused every request that did not come through
 * CloudFront. So that header is the client's address and nothing else is consulted. No usable value
 * shares the key "unknown" (fails closed, not open).
 *
 * Otherwise (local dev, tests, CI) there is no CloudFront: `x-forwarded-for`. The leftmost entry or
 * `x-real-ip` is used if present (handy for trying the limits by hand) and everything else shares
 * the key "local". The production branch below, which counts trusted hops from the right of
 * `x-forwarded-for`, is only a fallback for a production build run without the secret.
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
  options: { production: boolean; hops?: number; originLocked?: boolean },
): string {
  if (options.originLocked) return cleanIp(reader.get(CLIENT_IP_HEADER)) ?? "unknown";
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
    originLocked: Boolean(process.env.ORIGIN_VERIFY_SECRET),
  });
}
