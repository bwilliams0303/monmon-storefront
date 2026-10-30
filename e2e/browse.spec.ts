import { expect, test } from "@playwright/test";

// Seed data (scripts/seed.ts): Classic Tee $28, Black/XL sold out, White/S has 1 left.

test("home to collection to product page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page
    .getByRole("main")
    .getByRole("link", { name: "Shop family sets" })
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
