import { describe, expect, it } from "vitest";
import { csvCell, signupsToCsv } from "./csv";

describe("csvCell", () => {
  it("leaves plain text alone", () => {
    expect(csvCell("a@example.com")).toBe("a@example.com");
  });

  it("quotes cells with commas, quotes or line breaks", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });

  it("neutralises a leading formula character", () => {
    for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) {
      expect(csvCell(bad).replace(/^"/, "").startsWith("'")).toBe(true);
    }
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
  });
});

describe("signupsToCsv", () => {
  it("writes a header and one row per sign-up", () => {
    const csv = signupsToCsv([
      { email: "a@example.com", createdAt: new Date("2026-10-15T12:00:00Z"), source: "/" },
      { email: "b@example.com", createdAt: new Date("2026-10-14T08:30:00Z"), source: null },
    ]);
    expect(csv).toBe(
      "Email,Signed up (UTC),Page\r\n" +
        "a@example.com,2026-10-15T12:00:00.000Z,/\r\n" +
        "b@example.com,2026-10-14T08:30:00.000Z,\r\n",
    );
  });
});
