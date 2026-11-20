import { expect, test, type Page } from "@playwright/test";
import { clearRateLimits } from "./db";

// The public contact form (/contact). It emails the support inbox; outside deployed stages the
// email adapter only logs, so these tests never touch SES. The form refuses a submission made in
// the first 3 seconds after the page loaded, so each send waits that out first.

const MIN_WAIT_MS = 3200;

test.beforeEach(async () => {
  // All local traffic shares one rate-limit key; start each test with a clean slate.
  if (process.env.DATABASE_URL) await clearRateLimits();
});

/** A fresh address per call, so the per-email limit never trips across tests. */
const uniqueEmail = () => `e2e-contact-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;

async function fill(page: Page, overrides: { email?: string; subject?: string } = {}) {
  await page.getByLabel("Email (required)").fill(overrides.email ?? uniqueEmail());
  await page.getByLabel("Name (optional)").fill("E2E Tester");
  await page.getByLabel("What is this about? (required)").selectOption("shipping");
  await page.getByLabel("Subject (required)").fill(overrides.subject ?? "Where is my order?");
  await page.getByLabel("Message (required)").fill("It has been two weeks and nothing has arrived yet.");
}

test.describe("contact form", () => {
  test("sends a message and shows the success panel, then can send another", async ({ page }) => {
    await page.goto("/contact");
    await expect(page.getByRole("heading", { level: 1, name: "Contact us" })).toBeVisible();
    await expect(page.getByText("We usually reply within 3–5 business days.")).toBeVisible();
    const address = uniqueEmail();
    await fill(page, { email: address });

    await page.waitForTimeout(MIN_WAIT_MS);
    await page.getByRole("button", { name: "Send", exact: true }).click();

    const success = page.getByRole("status").filter({ hasText: "your message is on its way" });
    await expect(success).toBeVisible();
    await expect(success).toContainText(`We sent a confirmation to ${address}`);
    await expect(success).toContainText("3–5 business days");

    await success.getByRole("button", { name: "Send another message" }).click();
    await expect(page.getByLabel("Subject (required)")).toHaveValue("");
    // The address is kept for convenience.
    await expect(page.getByLabel("Email (required)")).toHaveValue(address);
  });

  test("an empty submission shows accessible errors, and keeps what was typed", async ({ page }) => {
    await page.goto("/contact");
    await page.waitForTimeout(MIN_WAIT_MS);
    await page.getByLabel("Name (optional)").fill("Keep Me");
    await page.getByRole("button", { name: "Send", exact: true }).click();

    const summary = page.getByRole("alert").filter({ hasText: "Please fix the highlighted fields" });
    await expect(summary).toBeVisible();

    const email = page.getByLabel("Email (required)");
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(email).toHaveAccessibleDescription(/We.ll reply to this address\..*Enter your email address/);
    await expect(page.getByLabel("What is this about? (required)")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Subject (required)")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Message (required)")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Name (optional)")).toHaveValue("Keep Me");
    await expect(page.getByLabel("Name (optional)")).not.toHaveAttribute("aria-invalid", "true");
  });

  test("a submission that is too quick is asked to try again, and the second press works", async ({ page }) => {
    await page.goto("/contact");
    await fill(page);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That was quick!" })).toBeVisible();
    await expect(page.getByLabel("Subject (required)")).toHaveValue("Where is my order?");

    await page.waitForTimeout(MIN_WAIT_MS);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("your message is on its way")).toBeVisible();
  });

  test("a filled honeypot looks like success", async ({ page }) => {
    await page.goto("/contact");
    await fill(page);
    await page.locator('input[name="website"]').evaluate((el: HTMLInputElement) => {
      el.value = "http://spam.example";
    });
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("your message is on its way")).toBeVisible();
  });

  test("prefills the order number and topic from the link", async ({ page }) => {
    await page.goto("/contact?order=MM-1497&topic=order");
    await expect(page.getByLabel("Order number (optional)")).toHaveValue("MM-1497");
    await expect(page.getByLabel("What is this about? (required)")).toHaveValue("order");
  });

  test("the Help menu's Work with us link opens the form with that topic chosen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "Help" }).click();
    await page.locator("#help-menu").getByRole("link", { name: "Work with us" }).click();
    await expect(page).toHaveURL(/\/contact\?topic=work-with-us$/);
    await expect(page.getByLabel("What is this about? (required)")).toHaveValue("work-with-us");
  });

  test("ignores invalid query values", async ({ page }) => {
    await page.goto("/contact?order=%3Cscript%3E&topic=nope");
    await expect(page.getByLabel("Order number (optional)")).toHaveValue("");
    await expect(page.getByLabel("What is this about? (required)")).toHaveValue("");
  });

  test("exposes one photo control to assistive technology, not the hidden file input too", async ({ page }) => {
    await page.goto("/contact");
    // The visually hidden file input must not be a second button next to "Browse photos".
    await expect(page.getByRole("button", { name: /photos/i })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Browse photos" })).toBeVisible();
    // It is still in the form, so the photos are submitted.
    await expect(page.locator("input#photos")).toHaveAttribute("type", "file");
  });

  test("attaches photos, lists them with a remove button, and sends them", async ({ page }) => {
    await page.goto("/contact");
    await fill(page);
    // A tiny real PNG, decoded and re-encoded as a JPEG by the browser before sending.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.getByLabel("Photos (optional)").setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: png },
      { name: "two.png", mimeType: "image/png", buffer: png },
    ]);
    await expect(page.getByText(/one\.jpg \(\d+ KB\)/)).toBeVisible();
    await expect(page.getByText(/two\.jpg \(\d+ KB\)/)).toBeVisible();

    await page.getByRole("button", { name: "Remove two.jpg" }).click();
    await expect(page.getByText(/two\.jpg/)).toHaveCount(0);
    await expect(page.getByText(/one\.jpg/)).toBeVisible();

    await page.waitForTimeout(MIN_WAIT_MS);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("your message is on its way")).toBeVisible();
  });

  test("the page never exposes the support address", async ({ page, request }) => {
    const response = await request.get("/contact");
    const html = await response.text();
    expect(html).not.toContain("support@");
    expect(html).not.toContain("@wearmonmon.com");
    await page.goto("/contact");
    const scripts = await page.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
    for (const src of scripts) {
      const body = await (await request.get(src)).text();
      expect(body, src).not.toContain("support@");
      expect(body, src).not.toContain("@wearmonmon.com");
    }
  });
});
