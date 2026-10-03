import { describe, expect, it } from "vitest";
import { safeReturnTo } from "./return-to";

describe("safeReturnTo", () => {
  it("keeps same-origin relative paths, with query and hash", () => {
    expect(safeReturnTo("/account")).toBe("/account");
    expect(safeReturnTo("/account/orders/12?x=1#top")).toBe("/account/orders/12?x=1#top");
    expect(safeReturnTo("/")).toBe("/");
  });

  it("falls back for anything that could leave the site", () => {
    for (const bad of [
      "https://evil.example",
      "http://evil.example/account",
      "//evil.example",
      "///evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "/\\/evil.example",
      "javascript:alert(1)",
      "data:text/html,hi",
      "evil.example",
      "account",
      " /account",
      "/ac\ncount",
      "/ac\tcount",
      "/account\u0000",
      "",
      null,
      undefined,
      42,
      {},
    ]) {
      expect(safeReturnTo(bad, "/fallback"), String(bad)).toBe("/fallback");
    }
  });

  it("never returns to the auth routes (no redirect loops)", () => {
    expect(safeReturnTo("/auth/login", "/x")).toBe("/x");
    expect(safeReturnTo("/auth/callback?code=1", "/x")).toBe("/x");
    expect(safeReturnTo("/author", "/x")).toBe("/author");
  });

  it("rejects absurdly long values", () => {
    expect(safeReturnTo(`/${"a".repeat(3000)}`, "/x")).toBe("/x");
  });
});
