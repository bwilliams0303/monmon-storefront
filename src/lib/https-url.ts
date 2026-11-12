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
