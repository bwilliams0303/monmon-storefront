import { expect, test } from "@playwright/test";
import { devAuthIsAdmin } from "./env";

// Both servers read APP_STAGE, STORE_CLOSED and PAYMENTS_TEST_MODE from the environment
// Playwright runs in, so these specs follow it. A normal run (stage unset = development, no
// flags) covers the "kept out of search engines" part; run with STORE_CLOSED=true (or
// PAYMENTS_TEST_MODE=true) to cover the closed store. Under `next dev` with the dev admin
// override (DEV_AUTH_USER + DEV_AUTH_ADMIN=true) the admin variant runs instead of the public one.
const storeClosed =
  process.env.APP_STAGE !== "staging" &&
  (process.env.STORE_CLOSED === "true" || process.env.PAYMENTS_TEST_MODE === "true");
const indexable = process.env.APP_STAGE === "production";

test.describe("every stage except production is kept out of search engines", () => {
  test.skip(indexable, "Production keeps its normal robots rules.");

  test("robots.txt disallows everything and pages say noindex", async ({ page, request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/Disallow: \/\s*$/m);
    expect(robots).not.toMatch(/Allow: \//);

    await page.goto("/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });
});

test.describe("closed store (STORE_CLOSED=true or PAYMENTS_TEST_MODE=true)", () => {
  test.skip(!storeClosed, "Start the server with STORE_CLOSED=true to run these.");

  async function addHoodieAndOpenCart(page: import("@playwright/test").Page) {
    await page.goto("/products/everyday-hoodie?color=Black&size=M");
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
    await page.goto("/cart");
  }

  test("the public sees the banner, can add to cart, and cannot check out", async ({ page }) => {
    test.skip(devAuthIsAdmin, "The dev admin override is on, so this visitor is an admin.");
    await page.goto("/products/everyday-hoodie?color=Black&size=M");
    const banner = page.getByRole("region", { name: "Store notice" });
    await expect(banner).toContainText("opening soon");
    // One message, no rotation controls, and the link as before.
    await expect(banner.getByRole("link", { name: "Join the list to hear when we open" })).toHaveAttribute("href", "#join");
    await expect(banner.getByRole("button")).toHaveCount(0);

    await addHoodieAndOpenCart(page);
    await expect(banner).toBeVisible();
    await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();
    await expect(page.getByText("Checkout opens soon")).toBeVisible();
    await expect(page.getByText("checking out as an admin")).toHaveCount(0);
  });

  test("an admin keeps the banner but gets a working Checkout button and a warning note", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await addHoodieAndOpenCart(page);
    await expect(page.getByRole("region", { name: "Store notice" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Checkout" })).toBeEnabled();
    await expect(page.getByText("Store is closed to the public. You're checking out as an admin")).toBeVisible();
    await expect(page.getByText("Checkout opens soon")).toHaveCount(0);
  });
});
