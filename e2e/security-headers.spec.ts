import { expect, test } from "@playwright/test";
import { stubHeroVideo } from "./hero-video-stub";

// The headers come from next.config.ts (src/lib/security-headers.ts). These pages must load
// with no Content Security Policy violation: a blocked script would break the store silently.
const pages = ["/", "/collections/all", "/products/classic-tee", "/cart", "/auth/forgot"];

for (const path of pages) {
  test(`${path} sends security headers and breaks no CSP rule`, async ({ page }) => {
    await stubHeroVideo(page);
    const violations: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy/i.test(message.text())) violations.push(message.text());
    });

    const response = await page.goto(path);
    const headers = response!.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-powered-by"]).toBeUndefined();

    // Hydration runs inline scripts; wait for it so a blocked one would have reported.
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
  });
}
