import { expect, test, type Locator } from "@playwright/test";

// Every button, chip and menu item reaches the brand's 44px touch target, whatever its type size.

const MIN = 44;

async function expectTouchSize(target: Locator, label: string, { width = true } = {}) {
  const box = await target.boundingBox();
  expect(box, `${label} is on the page`).not.toBeNull();
  expect(box!.height, `${label} height`).toBeGreaterThanOrEqual(MIN - 0.5);
  if (width) expect(box!.width, `${label} width`).toBeGreaterThanOrEqual(MIN - 0.5);
}

test.describe("phone (390 wide)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("every link in the phone menu is at least 44px tall", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();
    const links = page.locator("#mobile-menu a");
    const count = await links.count();
    expect(count).toBeGreaterThan(8);
    for (let i = 0; i < count; i++) {
      await expectTouchSize(links.nth(i), `phone menu link "${await links.nth(i).innerText()}"`, { width: false });
    }
  });

  test("the Size guide button on a product page is at least 44px tall", async ({ page }) => {
    await page.goto("/products/pocket-tee");
    await expectTouchSize(page.getByRole("button", { name: "Size guide" }), "Size guide button");
  });

  test("the Size and Sort buttons on the shop page are at least 44px each way", async ({ page }) => {
    await page.goto("/collections/all");
    await expectTouchSize(page.getByRole("button", { name: /^Size/ }), "Size button");
    await expectTouchSize(page.getByRole("button", { name: /^Sort/ }), "Sort button");
  });

  test("each review star is at least 44px each way", async ({ page }) => {
    await page.goto("/products/classic-tee");
    const stars = page.locator('label[for^="rating-"]');
    test.skip((await stars.count()) === 0, "The review form only shows to a buyer who can review this product.");
    for (let i = 0; i < (await stars.count()); i++) {
      await expectTouchSize(stars.nth(i), `review star ${i + 1}`);
    }
  });
});

test("the Help dropdown links are at least 44px tall on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const links = page.locator("#help-menu a");
  const count = await links.count();
  expect(count).toBeGreaterThan(2);
  for (let i = 0; i < count; i++) {
    await expectTouchSize(links.nth(i), `Help link "${await links.nth(i).innerText()}"`, { width: false });
  }
});
