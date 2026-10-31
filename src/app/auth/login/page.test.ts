import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const devAuthEnabled = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/dev", () => ({ devAuthEnabled }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

import SignInPage from "./page";
import { startSignInUrl } from "./links";

type Search = Record<string, string | string[] | undefined>;

async function render(search: Search) {
  const element = await SignInPage({ searchParams: Promise.resolve(search) } as never);
  return renderToStaticMarkup(element);
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));

beforeEach(() => devAuthEnabled.mockReset().mockReturnValue(false));

describe("startSignInUrl", () => {
  it("keeps a safe returnTo and the provider", () => {
    expect(startSignInUrl("/account/orders/3", "google")).toBe(
      "/auth/login/start?returnTo=%2Faccount%2Forders%2F3&provider=google",
    );
    expect(startSignInUrl("/cart")).toBe("/auth/login/start?returnTo=%2Fcart");
  });

  it.each(["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/auth/login", undefined])(
    "replaces an unsafe returnTo (%s) with /account",
    (value) => {
      expect(startSignInUrl(value)).toBe("/auth/login/start?returnTo=%2Faccount");
    },
  );
});

describe("sign-in entry page", () => {
  it("offers Google, email and forgot-password links", async () => {
    const html = await render({});
    expect(html).toContain("Continue with Google");
    expect(html).toContain("Sign in with email");
    expect(html).toContain("Forgot password?");
    expect(hrefs(html)).toEqual([
      "/auth/login/start?returnTo=%2Faccount&provider=google",
      "/auth/login/start?returnTo=%2Faccount",
      "/policies/terms",
      "/policies/privacy",
      "/auth/forgot",
    ]);
  });

  it("says creating an account means agreeing to the Terms and Privacy Policy and getting our emails", async () => {
    const text = (await render({})).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replaceAll("&#x27;", "'");
    expect(text).toContain(
      "By creating an account you agree to our Terms and Privacy Policy, and you'll get our emails and offers. Unsubscribe any time.",
    );
  });

  it("carries a safe returnTo into both sign-in links", async () => {
    const links = hrefs(await render({ returnTo: "/account/orders/9" }));
    expect(links[0]).toBe("/auth/login/start?returnTo=%2Faccount%2Forders%2F9&provider=google");
    expect(links[1]).toBe("/auth/login/start?returnTo=%2Faccount%2Forders%2F9");
  });

  it("never links to an off-site returnTo", async () => {
    const html = await render({ returnTo: "https://evil.example/steal" });
    expect(html).not.toContain("evil.example");
    expect(hrefs(html)[1]).toBe("/auth/login/start?returnTo=%2Faccount");
  });

  it("shows a notice after a password reset, and only then", async () => {
    expect(await render({ reset: "success" })).toContain("Your password was updated");
    expect(await render({})).not.toContain("Your password was updated");
    expect(await render({ reset: "other" })).not.toContain("Your password was updated");
  });

  it("sends admin sign-in (provider=google) straight to Google, keeping returnTo", async () => {
    await expect(render({ provider: "google", returnTo: "/admin" })).rejects.toThrow(
      "REDIRECT /auth/login/start?returnTo=%2Fadmin&provider=google",
    );
  });

  it("does not follow an unsafe returnTo on the direct Google path", async () => {
    await expect(render({ provider: "google", returnTo: "//evil.example" })).rejects.toThrow(
      "REDIRECT /auth/login/start?returnTo=%2Faccount&provider=google",
    );
  });

  it("still shows the chooser under the local dev override (so a local sign-out stays visible), with a note", async () => {
    devAuthEnabled.mockReturnValue(true);
    const html = await render({ returnTo: "/cart" });
    expect(html).toContain("Local development: either button signs you in as the dev user");
    expect(hrefs(html)).toContain(startSignInUrl("/cart"));
  });

  it("shows no dev note without the override", async () => {
    expect(await render({})).not.toContain("Local development");
  });
});
