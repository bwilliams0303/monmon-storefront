import { describe, expect, it } from "vitest";
import { safeReturnTo, sameOriginRedirectUrl } from "./return-to";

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
      // Dot segments that normalise into "//host" or an auth route.
      "/.//evil.example",
      "/a/..//evil.example",
      "/%2e//evil.example",
      "/%2E/%2e//evil.example",
      "/./\\evil.example",
      "/x/../auth/login",
      "/x/%2e%2e/auth/login",
      "/%61uth/login",
      "/a/../auth",
      // Encoded slashes that a later decode could turn into "//".
      "/%2fevil.example",
      "/a%2F%2Fevil.example",
      "/%5cevil.example",
      "/a%5Cb",
      "/%zz",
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
    expect(safeReturnTo("/a/../author", "/x")).toBe("/author");
  });

  it("keeps encoded characters that are harmless", () => {
    expect(safeReturnTo("/shop?next=%2Faccount%2F")).toBe("/shop?next=%2Faccount%2F");
    expect(safeReturnTo("/a/./b/../c")).toBe("/a/c");
    expect(safeReturnTo("/caf%C3%A9")).toBe("/caf%C3%A9");
  });

  it("rejects absurdly long values", () => {
    expect(safeReturnTo(`/${"a".repeat(3000)}`, "/x")).toBe("/x");
  });
});

describe("sameOriginRedirectUrl", () => {
  it("resolves site-relative paths against the site origin", () => {
    expect(sameOriginRedirectUrl("/account?x=1", "https://shop.example/").toString()).toBe(
      "https://shop.example/account?x=1",
    );
  });

  it("falls back to the home page for anything that resolves elsewhere", () => {
    for (const bad of ["//evil.example", "https://evil.example/x", "/\\evil.example"]) {
      expect(sameOriginRedirectUrl(bad, "https://shop.example").toString(), bad).toBe("https://shop.example/");
    }
  });
});
