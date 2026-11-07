import { expect, test } from "@playwright/test";

// Not an audit (no axe): just the basics every page must have.
const pages = [
  ["home", "/"],
  ["all products", "/collections/all"],
  ["collection", "/collections/essentials"],
  ["product", "/products/classic-tee"],
  ["empty cart", "/cart"],
  ["about", "/about"],
  ["in the details", "/details"],
  ["forgot password", "/auth/forgot"],
  ["not found", "/this-page-does-not-exist"],
] as const;

for (const [name, path] of pages) {
  test(`${name} has one h1 and a main landmark`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("html")).toHaveAttribute("lang", /.+/);
  });
}
