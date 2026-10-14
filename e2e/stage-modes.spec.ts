import { expect, test } from "@playwright/test";

// Both servers read APP_STAGE and PAYMENTS_TEST_MODE from the environment Playwright runs in,
// so these specs follow it. A normal run (stage unset = development, no flag) covers the
// "kept out of search engines" part; run with PAYMENTS_TEST_MODE=true to cover browse-only mode.
const browseOnly = process.env.PAYMENTS_TEST_MODE === "true";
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

test.describe("browse-only mode (PAYMENTS_TEST_MODE=true)", () => {
  test.skip(!browseOnly, "Start the server with PAYMENTS_TEST_MODE=true to run these.");

  test("shows the banner, keeps add to cart, and closes checkout", async ({ page }) => {
    await page.goto("/products/everyday-hoodie?color=Black&size=M");
    const banner = page.getByRole("region", { name: "Store notice" });
    await expect(banner).toContainText("opening soon");

    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();

    await page.goto("/cart");
    await expect(banner).toBeVisible();
    await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();
    await expect(page.getByText("Checkout opens soon")).toBeVisible();
  });
});
