import { expect, test } from "@playwright/test";
import { devAuthEnabled } from "./env";

// Signed-out pages. With the dev sign-in override on, /auth/login skips straight past its
// chooser, so the login test only runs without it (CI, or `DEV_AUTH_USER= npm run test:e2e`).

test("sign-in page links to Google, email sign-in and forgot password", async ({ page }) => {
  test.skip(devAuthEnabled, "The dev sign-in override bypasses this page.");
  await page.goto("/auth/login");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue with Google" })).toHaveAttribute(
    "href",
    /\/auth\/login\/start\?.*provider=google/,
  );
  await expect(page.getByRole("link", { name: "Sign in with email" })).toHaveAttribute(
    "href",
    /\/auth\/login\/start\?/,
  );
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/auth\/forgot$/);
});

test("forgot password gives the same generic answer for any address", async ({ page }) => {
  await page.goto("/auth/forgot");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.getByLabel("Email").fill("nobody-e2e@example.invalid");
  await page.getByRole("button", { name: "Send code" }).click();

  await expect(
    page.getByText("If an account exists for that email, we sent a code."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Enter your code" })).toBeVisible();
});

test("forgot password rejects a malformed email without saying anything about accounts", async ({
  page,
}) => {
  await page.goto("/auth/forgot");
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("If an account exists")).toHaveCount(0);
});
