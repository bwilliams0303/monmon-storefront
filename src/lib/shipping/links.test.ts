import { describe, expect, it } from "vitest";
import { isHttpsUrlOnHosts, isTrustedLabelUrl, safeTrackingUrl } from "./links";

describe("safeTrackingUrl", () => {
  it("keeps https links on carrier and Shippo tracking hosts", () => {
    for (const url of [
      "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000",
      "https://www.ups.com/track?tracknum=1Z999",
      "https://track.goshippo.com/x",
    ]) {
      expect(safeTrackingUrl(url), url).toBe(url);
    }
  });

  it("returns null for anything else", () => {
    for (const url of [
      null,
      "",
      "not a url",
      "javascript:alert(1)",
      "http://tools.usps.com/go/TrackConfirmAction",
      "https://tools.usps.com.evil.example/x",
      "https://evil.example/tools.usps.com",
      "https://tools.usps.com@evil.example/x",
      "https://user:pw@tools.usps.com/x",
      "https://tools.usps.com:8443/x",
      "https://track.example/9201TRACK",
    ]) {
      expect(safeTrackingUrl(url), String(url)).toBeNull();
    }
  });
});

describe("isTrustedLabelUrl", () => {
  it("accepts no link yet and Shippo label links only", () => {
    expect(isTrustedLabelUrl(null)).toBe(true);
    expect(isTrustedLabelUrl("https://deliver.goshippo.com/label.pdf?Signature=x")).toBe(true);
    expect(isTrustedLabelUrl("https://evil.example/label.pdf")).toBe(false);
    expect(isTrustedLabelUrl("http://deliver.goshippo.com/label.pdf")).toBe(false);
    expect(isTrustedLabelUrl("javascript:alert(1)")).toBe(false);
  });
});

describe("isHttpsUrlOnHosts", () => {
  const hosts = ["shippo.com", "deliver.goshippo.com"];

  it("accepts https on an exact host, any case, with default or 443 port", () => {
    for (const url of [
      "https://shippo.com/a.pdf",
      "https://SHIPPO.com/a.pdf",
      "https://deliver.goshippo.com/label.pdf?sig=1",
      "https://shippo.com:443/a.pdf",
    ]) {
      expect(isHttpsUrlOnHosts(url, hosts), url).toBe(true);
    }
  });

  it("refuses non-https, look-alike hosts, subdomains, userinfo, other ports and garbage", () => {
    for (const url of [
      "http://shippo.com/a.pdf",
      "ftp://shippo.com/a.pdf",
      "https://evilshippo.com/a.pdf",
      "https://shippo.com.evil.com/a.pdf",
      "https://sub.shippo.com/a.pdf",
      "https://evil.com/shippo.com",
      "https://shippo.com@evil.com/a.pdf",
      "https://user:pw@shippo.com/a.pdf",
      "https://shippo.com:8443/a.pdf",
      "https://127.0.0.1/a.pdf",
      "//shippo.com/a.pdf",
      "shippo.com",
      "",
      "not a url",
      null,
      undefined,
      42,
      {},
    ]) {
      expect(isHttpsUrlOnHosts(url, hosts), String(url)).toBe(false);
    }
    expect(isHttpsUrlOnHosts("https://shippo.com/a.pdf", [])).toBe(false);
  });
});
