import { describe, expect, it } from "vitest";
import { passwordResetCodeEmail, passwordResetGoogleEmail } from "./templates";

describe("password reset emails", () => {
  it("shows the code, the expiry and an ignore notice in both formats", () => {
    const email = passwordResetCodeEmail({ to: "a@example.com", code: "01234567", expiresInMinutes: 15 });
    expect(email.to).toBe("a@example.com");
    for (const body of [email.text, email.html]) {
      expect(body).toContain("01234567");
      expect(body).toContain("15 minutes");
      expect(body).toMatch(/did not ask to reset/i);
    }
  });

  it("tells Google accounts to sign in with Google and contains no code", () => {
    const email = passwordResetGoogleEmail({ to: "g@example.com" });
    expect(email.to).toBe("g@example.com");
    expect(email.text).toContain("Continue with Google");
    expect(email.text).not.toMatch(/\d{6,}/);
  });
});
