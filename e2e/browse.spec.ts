import { expect, test } from "@playwright/test";

// Seed data (scripts/seed.ts): Classic Tee $28, Black/XL sold out, White/S has 1 left.

test("home to collection to product page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page
    .getByRole("main")
    .getByRole("link", { name: "Shop Now" })
    .click();
  await expect(page).toHaveURL(/\/collections\/all$/);

  await page.getByRole("link", { name: /Classic Tee/ }).first().click();
  await expect(page).toHaveURL(/\/products\/classic-tee/);
  await expect(page.getByRole("heading", { level: 1, name: "Classic Tee" })).toBeVisible();
});

test("a named collection lists its products", async ({ page }) => {
  await page.goto("/collections/essentials");
  await expect(page.getByRole("heading", { level: 1, name: "Essentials" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Classic Tee/ })).toBeVisible();
  // Draft products never show.
  await expect(page.getByRole("link", { name: /Limited Drop Jacket/ })).toHaveCount(0);
});

test("choosing color and size updates the URL and price", async ({ page }) => {
  await page.goto("/products/classic-tee");
  // The radios are visually hidden; click their visible labels like a shopper would.
  await page.getByText("White", { exact: true }).click();
  await expect(page).toHaveURL(/color=White/);
  await page.getByText("M", { exact: true }).click();

  await expect(page).toHaveURL(/color=White/);
  await expect(page).toHaveURL(/size=M/);
  await expect(page.getByText("$28.00").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeEnabled();
});

test("a sold-out variant disables Add to cart", async ({ page }) => {
  await page.goto("/products/classic-tee?color=Black&size=XL");
  await expect(page.getByRole("radio", { name: /^XL/ })).toBeDisabled();
  const soldOut = page.getByRole("button", { name: "Sold out" });
  await expect(soldOut).toBeVisible();
  await expect(soldOut).toBeDisabled();
});

test("one left shows low-stock text", async ({ page }) => {
  await page.goto("/products/classic-tee?color=White&size=S");
  await expect(page.getByText("Only 1 left")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeEnabled();
});

// Seed: Pocket Tee is in the women collection.
test("the Size guide link opens the women's chart in a dialog", async ({ page }) => {
  await page.goto("/products/pocket-tee");
  await page.getByRole("button", { name: "Size guide" }).click();
  const dialog = page.getByRole("dialog", { name: "Size guide: Women" });
  await expect(dialog.getByRole("table")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "See the full size guide" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

// A size chart is wider than a phone: its first column stays put and a line says to swipe.
test.describe("size chart on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the dialog chart has square-ish corners, a sticky size column and a swipe cue", async ({ page }) => {
    await page.goto("/products/pocket-tee");
    await page.getByRole("button", { name: "Size guide" }).click();
    const dialog = page.getByRole("dialog", { name: "Size guide: Women" });
    await expect(dialog.getByText("Swipe for more sizes.")).toBeVisible();
    expect(await dialog.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe("4px");
    const box = dialog.locator("table").locator("xpath=..");
    expect(await box.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe("4px");
    expect(
      await dialog.locator("tbody th").first().evaluate((el) => getComputedStyle(el).position),
    ).toBe("sticky");
  });

  test("the help page chart shows the swipe cue on a phone and not on a desktop", async ({ page }) => {
    await page.goto("/help/size-guide");
    await expect(page.getByText("Swipe for more sizes.").first()).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 800 });
    await expect(page.getByText("Swipe for more sizes.").first()).toBeHidden();
  });
});

// Seed: Classic Tee, Black/XL is sold out. Size pills say so in view, like colour pills do.
test("a sold-out size pill shows (sold out) in view", async ({ page }) => {
  await page.goto("/products/classic-tee");
  await page.getByText("Black", { exact: true }).click();
  const xl = page.locator('label[for^="size-"]', { hasText: "XL" });
  await expect(xl.getByText("(sold out)")).toBeVisible();
  // Visually hidden text (sr-only) counts as "visible" to Playwright but is 1px wide; real text is wider.
  const box = await xl.getByText("(sold out)").boundingBox();
  expect(box!.width).toBeGreaterThan(20);
  const l = page.locator('label[for^="size-"]', { hasText: /^L$/ });
  await expect(l.getByText("(sold out)")).toHaveCount(0);
});

// Sold-out notes are full-strength text in the label's own colour, never faded with opacity
// (docs/brand/USAGE.md: "Don't fade text with opacity").
test("the (sold out) note is not faded with opacity", async ({ page }) => {
  await page.goto("/products/classic-tee");
  await page.getByText("Black", { exact: true }).click();
  const note = page.locator('label[for^="size-"]', { hasText: "XL" }).getByText("(sold out)");
  await expect(note).toBeVisible();
  expect(await note.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  expect(await note.evaluate((el) => getComputedStyle(el).color)).toBe(
    await note.evaluate((el) => getComputedStyle(el.closest("label")!).color),
  );
});
