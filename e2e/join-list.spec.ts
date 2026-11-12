import { expect, test } from "@playwright/test";
import { devAuthIsAdmin } from "./env";

// The join-the-list band (every shopping page) sends the address to Klaviyo. The e2e server runs with a
// blank Klaviyo key (playwright.config.ts), so the sign-up is only logged and always succeeds.
// The admin part needs the dev sign-in override, so it skips itself under `next start` / CI without one.

const email = `e2e-join-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;

test.describe("join the list", () => {
  test("the band is hidden on policy, contact and help pages but stays on shopping pages and the 404", async ({ page }) => {
    for (const path of ["/policies/privacy", "/policies", "/contact", "/help"]) {
      await page.goto(path);
      await expect(page.locator("#join"), path).toHaveCount(0);
    }
    for (const path of ["/collections/all", "/this-page-does-not-exist"]) {
      await page.goto(path);
      await expect(page.locator("#join"), path).toHaveCount(1);
    }
  });

  test("on a phone the Sign up button is as wide as the email field", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/");
    const join = page.locator("#join");
    const input = await join.getByLabel("Email address").boundingBox();
    const button = await join.getByRole("button", { name: "Sign up" }).boundingBox();
    expect(Math.abs(button!.width - input!.width)).toBeLessThanOrEqual(1);
  });

  test("says what the emails are, that you can unsubscribe, and links the privacy policy", async ({ page }) => {
    await page.goto("/");
    const join = page.locator("#join");
    await expect(join.getByText(/Occasional emails about new prints, restocks and market events\. Unsubscribe any time\./)).toBeVisible();
    await expect(join.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/policies/privacy");
    // Nothing is pre-ticked: the form has no checkboxes at all.
    await expect(join.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(join.getByLabel("Email address")).toHaveAccessibleDescription(/Unsubscribe any time/);
  });

  test("an invalid address shows an error", async ({ page }) => {
    await page.goto("/");
    const join = page.locator("#join");
    await join.getByLabel("Email address").fill("not-an-email");
    await join.getByRole("button", { name: "Sign up" }).click();
    await expect(join.getByRole("alert")).toHaveText("Enter an email address like name@example.com.");
  });

  test("a valid address is accepted, a repeat looks the same, and the admin page explains Klaviyo", async ({
    page,
  }) => {
    await page.goto("/");
    const join = page.locator("#join");
    await join.getByLabel("Email address").fill(email);
    await join.getByRole("button", { name: "Sign up" }).click();
    await expect(join.getByText("You're on the list")).toBeVisible();

    // The same address again gives the same success message (it never says "already subscribed").
    await page.goto("/");
    await page.locator("#join").getByLabel("Email address").fill(email.toUpperCase());
    await page.locator("#join").getByRole("button", { name: "Sign up" }).click();
    await expect(page.locator("#join").getByText("You're on the list")).toBeVisible();

    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/subscribers");
    await expect(page.getByRole("heading", { level: 1, name: "Subscribers" })).toBeVisible();
    await expect(page.getByRole("link", { name: "open your lists in Klaviyo" })).toHaveAttribute("href", "https://www.klaviyo.com/lists");
    await expect(page.getByRole("heading", { level: 2, name: "Remove someone from the newsletter" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download CSV" })).toHaveCount(0);

    // Removing an address with no Klaviyo key only logs, and says so.
    await page.getByLabel("Their email address").fill(email);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Remove from newsletter" }).click();
    await expect(page.getByRole("status").filter({ hasText: "isn't connected" })).toBeVisible();
  });

  test("a filled honeypot looks like success", async ({ page }) => {
    await page.goto("/");
    const join = page.locator("#join");
    await join.getByLabel("Email address").fill(`e2e-bot-${Date.now()}@example.invalid`);
    await join.locator('input[name="company"]').evaluate((el: HTMLInputElement) => {
      el.value = "Acme";
    });
    await join.getByRole("button", { name: "Sign up" }).click();
    await expect(join.getByText("You're on the list")).toBeVisible();
  });
});
