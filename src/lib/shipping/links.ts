import { isAllowedLabelUrl } from "@/lib/fulfillment/labels";

/**
 * Hosts a saved tracking link may point at. Shippo's `tracking_url_provider` is the carrier's own
 * page: tools.usps.com for USPS (the carrier we buy), the UPS pages for UPS (`pickRate` also
 * allows UPS), plus Shippo's own tracking page. Exact host match, https only.
 */
export const TRACKING_HOSTS: readonly string[] = [
  "tools.usps.com",
  "www.usps.com",
  "www.ups.com",
  "wwwapps.ups.com",
  "track.goshippo.com",
];

/**
 * True only for an https URL on the default port, without credentials, whose host exactly equals
 * one of `hosts` (case-insensitive). Subdomains, look-alike hosts and IPs never match. This is the
 * one allow-list check behind label downloads (an SSRF guard) and saved tracking links.
 */
export function isHttpsUrlOnHosts(raw: unknown, hosts: readonly string[]): boolean {
  if (typeof raw !== "string") return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    (url.port === "" || url.port === "443") &&
    url.username === "" &&
    url.password === "" &&
    hosts.includes(url.hostname.toLowerCase())
  );
}

/** The tracking link if it is https on an allow-listed host without credentials, else null. */
export function safeTrackingUrl(raw: string | null): string | null {
  if (!raw) return null;
  return isHttpsUrlOnHosts(raw, TRACKING_HOSTS) ? raw : null;
}

/** True when there is no label link yet, or it is on a Shippo label host (see `isAllowedLabelUrl`). */
export function isTrustedLabelUrl(raw: string | null): boolean {
  return raw === null || isAllowedLabelUrl(raw);
}
