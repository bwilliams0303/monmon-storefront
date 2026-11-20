import { describe, expect, it } from "vitest";
import { CHRISTMAS_HEADLINE, EVERYDAY_HEADLINE, heroHeadline } from "./headline";

describe("heroHeadline", () => {
  it("is the Christmas line through 31 December in Utah", () => {
    expect(heroHeadline(new Date("2026-11-19T12:00:00Z"))).toBe(CHRISTMAS_HEADLINE);
    expect(heroHeadline(new Date("2026-12-25T12:00:00Z"))).toBe(CHRISTMAS_HEADLINE);
    // 31 Dec 23:30 in Denver (MST, UTC-7) is already 1 Jan in UTC.
    expect(heroHeadline(new Date("2027-01-01T06:30:00Z"))).toBe(CHRISTMAS_HEADLINE);
  });
  it("switches to the everyday line at midnight on 1 January in Utah", () => {
    expect(heroHeadline(new Date("2027-01-01T07:00:00Z"))).toBe(EVERYDAY_HEADLINE);
    expect(heroHeadline(new Date("2027-03-15T12:00:00Z"))).toBe(EVERYDAY_HEADLINE);
  });
});
