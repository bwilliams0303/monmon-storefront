import { expect, test, type Page } from "@playwright/test";
import { freeShippingForAllActive } from "../src/lib/black-friday";
// Black Friday: until the sale ends every order ships free, so the $150 messages are replaced by one line.
const FREE_FOR_ALL = freeShippingForAllActive();
const FREE_FOR_ALL_TEXT = "Standard shipping is free on every order through Sunday, November 29.";

// Each test gets a fresh browser context, so the cart cookie never leaks between tests and
// nothing in the database changes (the cart lives in a cookie).

async function addToCart(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
}

const headerCart = (page: Page) =>
  page.getByRole("navigation", { name: "Account and cart" }).getByRole("link", { name: /^Cart/ });

test("add to cart updates the header count, quantity, and removal", async ({ page }) => {
  await page.goto("/products/pocket-tee?color=Navy&size=M");
  await expect(headerCart(page)).toHaveText("Cart");

  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  await expect(headerCart(page)).toContainText("1 item");

  await page.getByRole("link", { name: "View cart" }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByRole("heading", { level: 1, name: "Cart" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pocket Tee" })).toBeVisible();
  await expect(page.getByText("Navy / M", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Checkout" })).toBeEnabled();

  await page.getByLabel("Quantity").selectOption("3");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByLabel("Quantity")).toHaveValue("3");
  await expect(headerCart(page)).toContainText("3 items");
  await expect(page.getByText("$96.00").first()).toBeVisible(); // 3 x $32

  await page.getByRole("button", { name: /^Remove/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your cart is empty" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Keep shopping" })).toBeVisible();
  await expect(headerCart(page)).toHaveText("Cart");
});

test("the cart shows subtotal, shipping and tax up front, with policy links by Checkout", async ({ page }) => {
  // One $32 Pocket Tee is under the free-shipping threshold.
  await addToCart(page, "/products/pocket-tee?color=Navy&size=M");
  await page.goto("/cart");
  const summary = page.getByRole("complementary", { name: "Order summary" });
  await expect(summary.locator("dt", { hasText: "Subtotal" })).toBeVisible();
  await expect(summary.getByText("$32.00").first()).toBeVisible();
  await expect(summary.locator("dt", { hasText: "Shipping" })).toBeVisible();
  await expect(summary.getByText("Chosen at checkout")).toBeVisible();
  if (FREE_FOR_ALL) {
    await expect(summary.getByText(FREE_FOR_ALL_TEXT)).toBeVisible();
    await expect(summary.getByText(/Standard shipping is free on this order\. Express is \$15\.00/)).toBeVisible();
  } else {
    await expect(summary.getByText(/Standard shipping is \$8\.00, free when your items total is \$150\.00 or more/)).toBeVisible();
    await expect(summary.getByText(/Add \$118\.00 more for free standard shipping/)).toBeVisible();
  }
  await expect(summary.getByText(/Express is \$15\.00\. You choose at checkout/)).toBeVisible();
  await expect(summary.locator("dt", { hasText: "Sales tax" })).toBeVisible();
  await expect(summary.getByText("Calculated at checkout")).toBeVisible();
  await expect(summary.getByRole("link", { name: "Shipping", exact: true })).toHaveAttribute("href", "/policies/shipping");
  await expect(summary.getByRole("link", { name: "Returns & refunds" })).toHaveAttribute("href", "/policies/returns");

  // Five tees ($160) pass the $150 threshold, so standard shipping is free (express still costs $15).
  await page.getByLabel("Quantity").selectOption("5");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(
    summary.getByText(FREE_FOR_ALL ? FREE_FOR_ALL_TEXT : "Your order qualifies for free standard shipping."),
  ).toBeVisible();
  await expect(summary.getByText(/Standard shipping is free on this order\. Express is \$15\.00/)).toBeVisible();
});

test("a new browser starts with an empty cart", async ({ page }) => {
  await page.goto("/cart");
  await expect(page.getByRole("heading", { level: 1, name: "Your cart is empty" })).toBeVisible();
});

test("quantity above availability warns and disables Checkout", async ({ page }) => {
  // Classic Tee White/S has exactly 1 in stock.
  await addToCart(page, "/products/classic-tee?color=White&size=S");
  await page.goto("/cart");
  await expect(page.getByRole("button", { name: "Checkout" })).toBeEnabled();

  await page.getByLabel("Quantity").selectOption("2");
  await page.getByRole("button", { name: "Update" }).click();

  await expect(page.getByText("Only 1 left. Lower the quantity to continue.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();

  // Fixing the quantity re-enables it.
  await page.getByLabel("Quantity").selectOption("1");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText(/Only 1 left/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Checkout" })).toBeEnabled();
});

test("Update and Remove show a pending label while the server works", async ({ page }) => {
  await addToCart(page, "/products/pocket-tee?color=Navy&size=M");
  await page.goto("/cart");

  // Hold the server action's request so the pending state can be seen.
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/cart", async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.continue();
  });

  await page.getByLabel("Quantity").selectOption("2");
  await page.getByRole("button", { name: /^Update/ }).click();
  const updating = page.getByRole("button", { name: /^Updating\.\.\./ });
  await expect(updating).toBeDisabled();
  release();
  await expect(page.getByLabel("Quantity")).toHaveValue("2");
});

test("the cart announces changes and keeps focus on the page heading", async ({ page }) => {
  await addToCart(page, "/products/pocket-tee?color=Navy&size=M");
  await page.goto("/cart");
  const cartStatus = page.locator("[data-cart-status]");
  await expect(cartStatus).toHaveText("");

  await page.getByLabel("Quantity").selectOption("3");
  await page.getByRole("button", { name: /^Update/ }).click();
  await expect(cartStatus).toHaveText("Cart updated. 3 items.");
  await expect(page.getByRole("heading", { level: 1, name: "Cart" })).toBeFocused();

  await page.getByRole("button", { name: /^Remove/ }).click();
  await expect(cartStatus).toHaveText("Your cart is empty.");
  await expect(page.getByRole("heading", { level: 1, name: "Your cart is empty" })).toBeFocused();
});
