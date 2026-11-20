import { describe, expect, it } from "vitest";
import { welcomeOfferEmail } from "./welcome";

describe("welcomeOfferEmail", () => {
  const message = welcomeOfferEmail({ to: "pat@example.test", code: "WELCOMEABCD2345", percentOff: 10 });

  it("has the agreed subject and recipient", () => {
    expect(message.subject).toBe("Welcome to Mon Mon: here's 10% off");
    expect(message.to).toBe("pat@example.test");
  });

  it("shows the code and explains how to use it, in both formats", () => {
    for (const body of [message.html, message.text]) {
      expect(body).toContain("WELCOMEABCD2345");
      expect(body).toContain("Enter it in the Discount code box in your cart, then check out.");
      expect(body).toContain("It works once, for one order, and only when you're signed in to this account.".replace("'", body === message.html ? "&#39;" : "'"));
    }
  });

  it("has a Shop now button and the Need help footer pattern, and promises no expiry", () => {
    expect(message.html).toContain("Shop now");
    expect(message.html).toContain("Need help?");
    expect(message.html).toContain("Contact Us");
    expect(message.html).toContain("/contact");
    expect(message.text).toContain("Need help? Contact us:");
    expect(message.text).toContain("no expiry");
  });

  it("tells the customer they are on the email list and can unsubscribe", () => {
    expect(message.text).toContain("You're on our email list");
    expect(message.html).toContain("on our email list");
    expect(message.text).toContain("Every email has an unsubscribe link.");
  });

  it("does not publish a support address", () => {
    expect(message.html + message.text).not.toMatch(/support@|hello@/);
  });
});
