import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONTACT_IP_LIMIT, parseLimitOverride, resetLimitWarnings } from "./limits";

beforeEach(resetLimitWarnings);

describe("parseLimitOverride", () => {
  it("uses the default when unset or blank, without a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseLimitOverride("X", undefined, CONTACT_IP_LIMIT)).toBe(CONTACT_IP_LIMIT);
    expect(parseLimitOverride("X", "  ", CONTACT_IP_LIMIT)).toBe(CONTACT_IP_LIMIT);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("reads count/minutes", () => {
    expect(parseLimitOverride("X", "5/60", CONTACT_IP_LIMIT)).toEqual({ limit: 5, windowSeconds: 3600 });
    expect(parseLimitOverride("X", " 10 / 1440 ", CONTACT_IP_LIMIT)).toEqual({ limit: 10, windowSeconds: 86400 });
  });

  it.each(["", "5", "5/", "/60", "a/b", "0/60", "5/0", "-1/60", "5/1441", "5/60/1", "5.5/60"])(
    "falls back to the default for %j",
    (raw) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(parseLimitOverride("X", raw, CONTACT_IP_LIMIT)).toBe(CONTACT_IP_LIMIT);
      warn.mockRestore();
    },
  );

  it("warns only once per variable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    parseLimitOverride("ONCE", "bad", CONTACT_IP_LIMIT);
    parseLimitOverride("ONCE", "bad", CONTACT_IP_LIMIT);
    parseLimitOverride("OTHER", "bad", CONTACT_IP_LIMIT);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain("ONCE");
    warn.mockRestore();
  });
});
