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

const IPV4_PART = /^\d{1,3}$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/;

/** "203.0.113.7" -> its two 16-bit groups, or undefined if it is not a dotted IPv4. */
function ipv4ToGroups(text: string): number[] | undefined {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((part) => IPV4_PART.test(part) && Number(part) <= 255)) return undefined;
  const [a, b, c, d] = parts.map(Number);
  return [a * 256 + b, c * 256 + d];
}

/** Lowercase IPv6 text -> its eight 16-bit groups, or undefined if malformed. */
function ipv6ToGroups(value: string): number[] | undefined {
  const halves = value.split("::");
  if (halves.length > 2) return undefined;
  const parse = (half: string): number[] | undefined => {
    if (half === "") return [];
    const pieces = half.split(":");
    const out: number[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (value.indexOf(".") !== -1 && piece.includes(".")) {
        // A dotted IPv4 tail is only allowed as the very last piece of the whole address.
        const tail = i === pieces.length - 1 && half === halves[halves.length - 1] ? ipv4ToGroups(piece) : undefined;
        if (!tail) return undefined;
        out.push(...tail);
      } else if (HEX_GROUP.test(piece)) {
        out.push(Number.parseInt(piece, 16));
      } else return undefined;
    }
    return out;
  };
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !tail) return undefined;
  if (halves.length === 1) return head.length === 8 ? head : undefined;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return undefined;
  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

/**
 * Rate limits are per client, but an IPv6 client normally owns a whole /64 (2^64 addresses), so
 * keying on the full address would let it dodge every limit. IPv6 therefore collapses to its /64,
 * in one canonical form: the first four 16-bit groups as lowercase hex without leading zeros, then
 * "::/64" (2001:DB8::1 and 2001:db8:0:0::2 both become "2001:db8:0:0::/64"). An IPv4-mapped IPv6
 * address (::ffff:203.0.113.7 or ::ffff:cb00:7107) becomes plain IPv4 ("203.0.113.7"). Malformed
 * IPv6 is undefined, so the caller's fallback key applies. IPv4 text is left exactly as it was.
 */
function normalizeIpv6(value: string): string | undefined {
  const groups = ipv6ToGroups(value);
  if (!groups) return undefined;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** Plausible IPv4 / IPv6 text only, so a garbage header can never become a key. */
function cleanIp(raw: string | null | undefined): string | undefined {
  const value = raw?.trim().replace(/^\[|\](:\d+)?$/g, "");
  if (!value || value.length > 45) return undefined;
  if (!/^[0-9a-fA-F:.]+$/.test(value)) return undefined;
  const lower = value.toLowerCase();
  return lower.includes(":") ? normalizeIpv6(lower) : lower;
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
