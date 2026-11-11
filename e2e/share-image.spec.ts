import { expect, test } from "@playwright/test";

// Every page has a share (Open Graph) picture: its own where it has one (a product's first photo),
// otherwise the default Mon Mon logo card (public/brand/og-default.png, 1200x630).
const DEFAULT_IMAGE = /\/brand\/og-default\.png$/;

for (const path of ["/", "/collections/all", "/collections/women", "/details", "/about", "/policies/privacy"]) {
  test(`${path} shares the default picture`, async ({ page }) => {
    await page.goto(path);
    const image = page.locator('meta[property="og:image"]');
    await expect(image).toHaveCount(1);
    expect(await image.getAttribute("content")).toMatch(DEFAULT_IMAGE);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "630");
  });
}

test("a product with a photo shares its own photo, not the default", async ({ page }) => {
  await page.goto("/products/pine-and-ornament-womens-set");
  const image = page.locator('meta[property="og:image"]');
  await expect(image).toHaveCount(1);
  expect(await image.getAttribute("content")).not.toMatch(DEFAULT_IMAGE);
});

test("the default picture is served", async ({ request }) => {
  const response = await request.get("/brand/og-default.png");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
});
