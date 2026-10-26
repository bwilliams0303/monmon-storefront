import { describe, expect, it } from "vitest";
import { parseClientIp } from "./client-ip";

const reader = (headers: Record<string, string>) => ({
  get: (name: string) => headers[name] ?? null,
});

describe("parseClientIp (behind the origin lock)", () => {
  const locked = { production: true, originLocked: true };

  it("uses the address CloudFront wrote, and ignores x-forwarded-for and x-real-ip", () => {
    const headers = reader({
      "x-monmon-client-ip": "203.0.113.9",
      "x-forwarded-for": "1.1.1.1, 2.2.2.2",
      "x-real-ip": "9.9.9.9",
    });
    expect(parseClientIp(headers, locked)).toBe("203.0.113.9");
  });

  it("handles IPv6 and falls back to a shared key when the header is missing or garbage", () => {
    expect(parseClientIp(reader({ "x-monmon-client-ip": "2001:DB8::1" }), locked)).toBe("2001:db8::1");
    expect(parseClientIp(reader({ "x-forwarded-for": "203.0.113.9" }), locked)).toBe("unknown");
    expect(parseClientIp(reader({ "x-monmon-client-ip": "not an ip" }), locked)).toBe("unknown");
  });
});

describe("parseClientIp (production)", () => {
  const prod = { production: true };

  it("uses the last entry, the one CloudFront appended", () => {
    expect(parseClientIp(reader({ "x-forwarded-for": "203.0.113.9" }), prod)).toBe("203.0.113.9");
  });

  it("ignores entries a client forged on the left", () => {
    const forged = reader({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.9" });
    expect(parseClientIp(forged, prod)).toBe("203.0.113.9");
  });

  it("skips extra trusted hops counted from the right", () => {
    const chain = reader({ "x-forwarded-for": "1.1.1.1, 203.0.113.9, 130.176.0.1" });
    expect(parseClientIp(chain, { production: true, hops: 2 })).toBe("203.0.113.9");
  });

  it("does not trust x-real-ip and falls back to a shared key when nothing usable is sent", () => {
    expect(parseClientIp(reader({ "x-real-ip": "9.9.9.9" }), prod)).toBe("unknown");
    expect(parseClientIp(reader({}), prod)).toBe("unknown");
    expect(parseClientIp(reader({ "x-forwarded-for": "not an ip" }), prod)).toBe("unknown");
    expect(parseClientIp(reader({ "x-forwarded-for": "203.0.113.9" }), { production: true, hops: 3 })).toBe(
      "unknown",
    );
  });

  it("handles IPv6 and trims whitespace", () => {
    const v6 = reader({ "x-forwarded-for": "1.1.1.1,  2001:DB8::1 " });
    expect(parseClientIp(v6, prod)).toBe("2001:db8::1");
  });
});

describe("parseClientIp (development)", () => {
  const dev = { production: false };

  it("uses the first forwarded entry, then x-real-ip, then a shared local key", () => {
    expect(parseClientIp(reader({ "x-forwarded-for": "198.51.100.4, 10.0.0.1" }), dev)).toBe("198.51.100.4");
    expect(parseClientIp(reader({ "x-real-ip": "198.51.100.5" }), dev)).toBe("198.51.100.5");
    expect(parseClientIp(reader({}), dev)).toBe("local");
  });
});
