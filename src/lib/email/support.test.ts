import { describe, expect, it } from "vitest";
import { buildSesInput, noReplyAddress } from "./index";
import { supportConfirmationEmail, supportStaffEmail, supportSubject, type SupportMessage } from "./support";

const message: SupportMessage = {
  email: "mom@example.com",
  name: "Pat Lee",
  topic: "billing",
  order: "MM-1497",
  subject: "Charged twice",
  message: "Line one\nLine two & <b>bold</b>",
  attachments: [],
  flagged: false,
  receivedAt: new Date("2026-10-26T18:00:00Z"),
  stage: "production",
};

describe("supportSubject", () => {
  it("is [Contact · Topic] subject, with optional spam and stage prefixes", () => {
    expect(supportSubject(message)).toBe("[Contact · Billing or payment] Charged twice");
    expect(supportSubject({ ...message, flagged: true, stage: "staging" })).toBe(
      "[staging] [Possible spam] [Contact · Billing or payment] Charged twice",
    );
  });
});

describe("supportStaffEmail", () => {
  it("goes to the inbox with Reply-To set to the customer", () => {
    const email = supportStaffEmail(message, "inbox@example.test");
    expect(email.to).toBe("inbox@example.test");
    expect(email.replyTo).toBe("mom@example.com");
  });

  it("shows every field and the reply instruction in both formats", () => {
    const email = supportStaffEmail({ ...message, attachments: [{ filename: "a.jpg", contentType: "image/jpeg", content: Buffer.from([1]) }] }, "i@example.test");
    for (const body of [email.html, email.text]) {
      expect(body).toContain("Pat Lee");
      expect(body).toContain("mom@example.com");
      expect(body).toContain("Billing or payment");
      expect(body).toContain("MM-1497");
      expect(body).toContain("Charged twice");
      expect(body).toContain("1 photo attached");
      expect(body).toContain("Mon, 26 Oct 2026 18:00:00 GMT");
      expect(body).toContain("Reply to this email to answer the customer.");
    }
    expect(email.attachments).toHaveLength(1);
  });

  it("escapes every user value and keeps line breaks in the HTML", () => {
    const email = supportStaffEmail(
      { ...message, name: '<script>alert("x")</script>', subject: "<i>hi</i>", order: "" },
      "i@example.test",
    );
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<b>bold</b>");
    expect(email.html).not.toContain("<i>hi</i>");
    expect(email.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(email.html).toContain("Line one<br>Line two &amp; &lt;b&gt;bold&lt;/b&gt;");
    expect(email.html).not.toContain("Order");
  });

  it("marks possible spam at the top", () => {
    const email = supportStaffEmail({ ...message, flagged: true }, "i@example.test");
    expect(email.subject.startsWith("[Possible spam]")).toBe(true);
    expect(email.html).toContain("Possible spam");
    expect(email.text).toContain("No confirmation was sent");
  });
});

describe("supportConfirmationEmail", () => {
  it("promises a reply in 3 to 5 business days, links the contact form, and leaves Reply-To alone", () => {
    const email = supportConfirmationEmail({ to: "mom@example.com", topic: "returns" });
    expect(email.to).toBe("mom@example.com");
    expect(email.replyTo).toBeUndefined();
    expect(email.subject).toBe("We got your message: Mon Mon");
    expect(email.text).toContain("Returns and exchanges");
    expect(email.text).toContain("3–5 business days");
    expect(email.text).toContain("/contact");
    expect(email.html).toContain("/contact");
  });

  it("comes from Mon Mon Support at the no-reply address, and shows neither the inbox nor orders@", () => {
    const email = supportConfirmationEmail({
      to: "mom@example.com",
      topic: "other",
      fromAddress: noReplyAddress("Mon Mon <orders@wearmonmon.com>"),
    });
    expect(email.from).toEqual({ name: "Mon Mon Support", address: "no-reply@wearmonmon.com" });
    const input = buildSesInput(email, "Mon Mon <orders@wearmonmon.com>");
    expect(input.FromEmailAddress).toBe("Mon Mon Support <no-reply@wearmonmon.com>");
    expect(input.ReplyToAddresses).toEqual(["no-reply@wearmonmon.com"]);
    const everything = JSON.stringify(input);
    expect(everything).not.toMatch(/orders@/i);
    expect(everything).not.toMatch(/support@/i);
    expect(everything).not.toContain("inbox@example.test");
  });

  it("keeps the default sender when no no-reply address is known", () => {
    expect(supportConfirmationEmail({ to: "mom@example.com", topic: "other", fromAddress: null }).from).toBeUndefined();
  });

  it("contains no support address", () => {
    const email = supportConfirmationEmail({ to: "mom@example.com", topic: "other" });
    expect(email.text + email.html).not.toMatch(/support@/i);
  });
});
