import { describe, expect, it } from "vitest";
import { cleanMessage, normalizeOrderNumber, parseContactFields, prefillFromQuery, singleLine } from "./schema";
import { countUrls, looksLikeSpam } from "./spam";

describe("normalizeOrderNumber", () => {
  it.each([
    ["MM-1497", "MM-1497"],
    ["1497", "MM-1497"],
    [" mm 1497 ", "MM-1497"],
    ["#1497", "MM-1497"],
    ["MM-0042", "MM-42"],
  ])("%s becomes %s", (input, expected) => expect(normalizeOrderNumber(input)).toBe(expected));

  it.each(["", "MM-", "MM-12345678901", "abc", "MM-14x", "1497; drop table"])("rejects %j", (input) => {
    expect(normalizeOrderNumber(input)).toBeNull();
  });
});

describe("prefillFromQuery", () => {
  it("keeps valid values", () => {
    expect(prefillFromQuery({ order: "1497", topic: "order" })).toEqual({ order: "MM-1497", topic: "order" });
  });

  it("drops invalid or odd values instead of echoing them", () => {
    expect(prefillFromQuery({ order: "<script>", topic: "hack" })).toEqual({ order: "", topic: "" });
    expect(prefillFromQuery({ order: ["MM-1", "MM-2"], topic: ["order"] })).toEqual({ order: "", topic: "" });
    expect(prefillFromQuery({})).toEqual({ order: "", topic: "" });
  });
});

describe("text cleaning", () => {
  it("singleLine turns CR, LF and other controls into spaces", () => {
    expect(singleLine("a\r\nb\u0000c d  e")).toBe("a b c d e");
  });

  it("cleanMessage normalises line endings and keeps \\n and \\t only", () => {
    expect(cleanMessage("a\r\nb\rc\u0000\u0007\td‎")).toBe("a\nb\nc\td‎");
  });
});

describe("parseContactFields", () => {
  const good = {
    email: "  Mom@Example.COM ",
    name: "  Pat\nLee ",
    topic: "returns",
    order: "mm-12",
    subject: "  Return a pair  ",
    message: "I would like to return one pair of pajamas.\r\nThanks!",
  };

  it("trims, lowercases and normalises", () => {
    expect(parseContactFields(good)).toEqual({
      ok: true,
      data: {
        email: "mom@example.com",
        name: "Pat Lee",
        topic: "returns",
        order: "MM-12",
        subject: "Return a pair",
        message: "I would like to return one pair of pajamas.\nThanks!",
      },
    });
  });

  it("allows a blank name and order", () => {
    const result = parseContactFields({ ...good, name: "", order: "" });
    expect(result.ok && [result.data.name, result.data.order]).toEqual(["", ""]);
  });

  it("collects an error per bad field", () => {
    const result = parseContactFields({ email: "x", name: "", topic: "", order: "no", subject: "a", message: "b" });
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual(["email", "message", "order", "subject", "topic"]);
  });

  it("rejects an email over 254 characters", () => {
    const long = `${"a".repeat(250)}@example.com`;
    expect(parseContactFields({ ...good, email: long }).ok).toBe(false);
  });

  it("counts the message length after cleaning", () => {
    expect(parseContactFields({ ...good, message: "   \u0000\u0000   short   " }).ok).toBe(false);
  });
});

describe("spam heuristic", () => {
  it("counts links with a scheme, www, or a bare domain, but not email addresses", () => {
    expect(countUrls("see https://a.example/x and www.b.example and shop.example.com/page")).toBe(3);
    expect(countUrls("write to me at pat@gmail.com please")).toBe(0);
    expect(countUrls("It has been two weeks. Nothing arrived.")).toBe(0);
  });

  it("flags more than three links in the message, or any link in the subject or name", () => {
    const base = { name: "Pat", subject: "Hello", message: "text" };
    expect(looksLikeSpam(base)).toBe(false);
    expect(looksLikeSpam({ ...base, message: "http://a.co http://b.co http://c.co" })).toBe(false);
    expect(looksLikeSpam({ ...base, message: "http://a.co http://b.co http://c.co http://d.co" })).toBe(true);
    expect(looksLikeSpam({ ...base, subject: "Visit www.spam.com" })).toBe(true);
    expect(looksLikeSpam({ ...base, name: "http://spam.example" })).toBe(true);
  });
});
