import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Set by the CloudFront function in front of the site (infra/edge.ts) to a secret only CloudFront
 * knows. Keep both names equal to the constants in infra/edge-code.ts (a test checks it).
 */
export const ORIGIN_VERIFY_HEADER = "x-monmon-origin-verify";
/** Set by the same function to the address CloudFront saw the connection from. */
export const CLIENT_IP_HEADER = "x-monmon-client-ip";

/** True when the request carries the secret. Hashing first keeps the compare constant time for any length. */
export function originVerified(received: string | null, secret: string): boolean {
  if (!received) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(received), digest(secret));
}
