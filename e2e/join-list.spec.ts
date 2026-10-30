import { expect, test } from "@playwright/test";
import { createPool } from "../src/lib/db/connect";
import { devAuthIsAdmin } from "./env";

// The join-the-list band (every shopping page) stores the address, and /admin/subscribers lists it.
// Needs DATABASE_URL (the e2e suite always has it). The admin part also needs the dev sign-in
// override, so it skips itself under `next start` / CI without one.

const email = `e2e-join-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;

async function deleteSignup(address: string) {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const pool = createPool(url);
  try {
    await pool.query("delete from newsletter_signups where email = $1", [address]);
  } finally {
    await pool.end();
  }
}

test.describe("join the list", () => {
  test.afterAll(async () => {
    await deleteSignup(email);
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

  test("a valid address is accepted, a repeat looks the same, and the admin list shows it once", async ({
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
    await expect(page.getByRole("link", { name: "Download CSV" })).toBeVisible();
    await expect(page.getByRole("cell", { name: email, exact: true })).toHaveCount(1);

    const csv = await page.request.get("/admin/subscribers/export");
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toContain("attachment");
    expect(await csv.text()).toContain(email);
  });

  test("a filled honeypot looks like success but stores nothing", async ({ page }) => {
    const botEmail = `e2e-bot-${Date.now()}@example.invalid`;
    await page.goto("/");
    const join = page.locator("#join");
    await join.getByLabel("Email address").fill(botEmail);
    await join.locator('input[name="company"]').evaluate((el: HTMLInputElement) => {
      el.value = "Acme";
    });
    await join.getByRole("button", { name: "Sign up" }).click();
    await expect(join.getByText("You're on the list")).toBeVisible();

    const url = process.env.DATABASE_URL;
    if (!url) return;
    const pool = createPool(url);
    try {
      const result = await pool.query("select 1 from newsletter_signups where email = $1", [botEmail]);
      expect(result.rows).toHaveLength(0);
    } finally {
      await pool.end();
    }
  });
});
