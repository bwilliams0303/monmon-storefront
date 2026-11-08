import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as authConstants from "@/lib/auth/constants";
import { DEV_NOT_ADMIN_COOKIE, DEV_SIGNED_OUT_COOKIE } from "@/lib/auth/dev";
import * as cartCookie from "@/lib/cart/cookie";
import * as pending from "@/lib/checkout/pending";
import { SITE_COOKIES } from "./cookies";

const listedNames = SITE_COOKIES.map((c) => c.name);

/** Set only by `next dev` with the local sign-in override (src/lib/auth/dev.ts); a visitor never gets it. */
const DEV_ONLY_COOKIES = new Set([DEV_SIGNED_OUT_COOKIE, DEV_NOT_ADMIN_COOKIE]);

/** Every exported string constant whose name ends in _COOKIE, from the modules known to set cookies. */
function exportedCookieNames(): string[] {
  return [authConstants, cartCookie, pending].flatMap((mod) =>
    Object.entries(mod).flatMap(([key, value]) => (key.endsWith("_COOKIE") && typeof value === "string" ? [value] : [])),
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry) ? [path] : [];
  });
}

describe("cookie policy list", () => {
  it("lists every exported cookie-name constant", () => {
    const names = exportedCookieNames();
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const name of names) expect(listedNames).toContain(name);
  });

  it("lists every `export const X_COOKIE = ...` found anywhere in src/, so a new cookie cannot be forgotten", () => {
    const found: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "src"))) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/export const [A-Z_]+_COOKIE = "([^"]+)"/g)) found.push(match[1]);
    }
    expect(found.length).toBeGreaterThanOrEqual(5);
    for (const name of found.filter((n) => !DEV_ONLY_COOKIES.has(n))) expect(listedNames).toContain(name);
  });

  it("has a purpose and a lifetime for each cookie, and no duplicates", () => {
    expect(new Set(listedNames).size).toBe(listedNames.length);
    for (const cookie of SITE_COOKIES) {
      expect(cookie.purpose.length).toBeGreaterThan(10);
      expect(cookie.lasts.length).toBeGreaterThan(0);
    }
  });

  it("words the lifetimes from the code's numbers", () => {
    const lasts = Object.fromEntries(SITE_COOKIES.map((c) => [c.name, c.lasts]));
    expect(lasts[cartCookie.CART_COOKIE]).toBe("30 days");
    expect(lasts[authConstants.REFRESH_TOKEN_COOKIE]).toBe("30 days");
    expect(lasts[authConstants.AUTH_TX_COOKIE]).toBe("10 minutes");
    expect(lasts[pending.PENDING_CHECKOUT_COOKIE]).toBe("2 hours");
  });
});
