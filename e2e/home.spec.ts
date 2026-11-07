import { expect, test } from "@playwright/test";

test("home page shows the hero, benefits and brand sections", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");

  await expect(main.getByRole("heading", { level: 1, name: "Matching pajamas for slow mornings" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Shop family sets" })).toHaveAttribute("href", "/collections/all");
  await expect(main.getByRole("link", { name: "Shop women" })).toHaveAttribute("href", "/collections/women");

  await expect(main.getByText("Silky-soft viscose from bamboo")).toBeVisible();
  await expect(main.getByText("Breathable for all-night comfort")).toBeVisible();

  await expect(main.getByRole("heading", { level: 2, name: "In the details" })).toBeVisible();
  await expect(main.getByRole("heading", { level: 2, name: "Finished alike, in every size" })).toBeVisible();
  await expect(main.getByRole("heading", { level: 2, name: "For the quiet hours." })).toBeVisible();
  await expect(main.getByRole("link", { name: "Our story" })).toHaveAttribute("href", "/about");
});

test("home page lists this season's prints, or favorites when there are none", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  // The heading matches how many prints the database has (seed data may have none).
  await expect(main.locator("#prints-heading")).toHaveText(
    /^(One|Two|Three|Four|Five|Six|\d+) prints?, the whole family$|^Soft favorites$/,
  );

  const printCards = main.locator("article").filter({ has: page.locator('a[href^="/collections/all?print="]') });
  if ((await printCards.count()) > 0) {
    const first = printCards.first();
    await expect(first.getByRole("heading", { level: 3 })).toBeVisible();
    await expect(first.getByRole("list").getByRole("link").first()).toHaveAttribute("href", /^\/collections\/(women|men|kids|baby|dog)\?print=/);
  }
});

test("home page has no horizontal scroll on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
