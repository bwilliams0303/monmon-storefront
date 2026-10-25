import { describe, expect, it } from "vitest";
import { isTrustedLabelUrl, safeTrackingUrl } from "./links";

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
