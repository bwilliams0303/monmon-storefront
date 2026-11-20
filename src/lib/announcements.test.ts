import { describe, expect, it } from "vitest";
import { PINE_SALE_ENDS, announcementMessages } from "./announcements";

const ids = (args: Parameters<typeof announcementMessages>[0]) => announcementMessages(args).map((m) => m.id);

// 2026-12-31 23:59 MST = 2027-01-01 06:59 UTC
const LAST_MINUTE = new Date("2027-01-01T06:59:00Z");
const AFTER = new Date("2027-01-01T07:00:00Z");
const BEFORE = new Date("2026-11-19T12:00:00Z");

describe("announcementMessages", () => {
  it("ends the Pine & Ornament offer with Dec 31 in Utah", () => {
    expect(PINE_SALE_ENDS).toBe("2026-12-31");
    expect(ids({ now: BEFORE, signedIn: true, storeClosed: false })).toEqual(["pine-sale", "free-shipping"]);
    expect(ids({ now: LAST_MINUTE, signedIn: true, storeClosed: false })).toEqual(["pine-sale", "free-shipping"]);
    expect(ids({ now: AFTER, signedIn: true, storeClosed: false })).toEqual(["free-shipping"]);
  });

  it("adds the account offer for signed-out visitors only, last, as a link that is never prefetched", () => {
    const out = announcementMessages({ now: BEFORE, signedIn: false, storeClosed: false });
    expect(out.map((m) => m.id)).toEqual(["pine-sale", "free-shipping", "account-offer"]);
    expect(out[2]).toMatchObject({
      text: "Create an account to get 10% off your first order.",
      href: "/auth/login",
      prefetch: false,
    });
    expect(ids({ now: BEFORE, signedIn: true, storeClosed: false })).not.toContain("account-offer");
  });

  it("links each message and takes the amounts from the store config", () => {
    const [pine, shipping] = announcementMessages({ now: BEFORE, signedIn: true, storeClosed: false });
    expect(pine).toMatchObject({
      text: "Pine & Ornament is 15% off through December, with a free bandana when you buy two sets.",
      href: "/collections/all?print=pine-and-ornament",
    });
    expect(shipping).toMatchObject({ text: "Free standard shipping on orders of $150 or more.", href: "/policies/shipping" });
  });

  it("keeps only the opening-soon message while the store is closed, whatever the date or sign-in", () => {
    for (const now of [BEFORE, AFTER]) {
      for (const signedIn of [true, false]) {
        const out = announcementMessages({ now, signedIn, storeClosed: true });
        expect(out).toEqual([
          {
            id: "opening-soon",
            lead: "We're opening soon. Orders aren't open yet.",
            text: "Join the list to hear when we open",
            href: "#join",
          },
        ]);
      }
    }
  });
});
