import { describe, expect, it } from "vitest";
import { BLACK_FRIDAY, blackFridayActive } from "./black-friday";

describe("blackFridayActive", () => {
  it("runs through the end of November 29, Mountain Time", () => {
    expect(blackFridayActive(new Date("2026-11-23T12:00:00-07:00"))).toBe(true);
    expect(blackFridayActive(new Date("2026-11-29T23:59:59-07:00"))).toBe(true);
    expect(blackFridayActive(new Date("2026-11-30T00:00:00-07:00"))).toBe(false);
    expect(BLACK_FRIDAY).toMatchObject({ code: "BLACK35", percentOff: 35 });
  });
});
