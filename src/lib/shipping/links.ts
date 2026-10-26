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

/** The tracking link if it is https on an allow-listed host without credentials, else null. */
export function safeTrackingUrl(raw: string | null): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const ok =
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    (url.port === "" || url.port === "443") &&
    TRACKING_HOSTS.includes(url.hostname.toLowerCase());
  return ok ? raw : null;
}

/** True when there is no label link yet, or it is on a Shippo label host (see `isAllowedLabelUrl`). */
export function isTrustedLabelUrl(raw: string | null): boolean {
  return raw === null || isAllowedLabelUrl(raw);
}
