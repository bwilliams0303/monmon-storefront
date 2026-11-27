import { expect, test, type Page } from "@playwright/test";
import { setStock, variantBySku } from "./db";
import { freeShippingForAllActive } from "../src/lib/black-friday";
// Black Friday: until the sale ends every order ships free, so the $150 messages are replaced by one line.
const FREE_FOR_ALL = freeShippingForAllActive();
const FREE_FOR_ALL_TEXT = "Standard shipping is free on every order through Sunday, November 29.";

// The cart page answers a click at once: the edited line shows its new quantity and own total (or
// disappears), while everything that depends on a server rule waits for the server. Each test
// holds the action's POST so the in-between state can be looked at.

async function addToCart(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
}

/** Holds every server action POST to the cart page until `release()` is called. */
async function holdActions(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/cart", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await gate;
    await route.continue();
  });
  return release;
}

const summaryOf = (page: Page) => page.getByRole("complementary", { name: "Order summary" });

test("a quantity change shows at once; the summary waits for the server", async ({ page }) => {
  await addToCart(page, "/products/pocket-tee?color=Navy&size=M");
  await page.goto("/cart");
  const before = FREE_FOR_ALL ? FREE_FOR_ALL_TEXT : /Add \$118\.00 more for free standard shipping/;
  await expect(summaryOf(page).getByText(before)).toBeVisible();
  const release = await holdActions(page);

  await page.getByLabel("Quantity").selectOption("5");
  await page.getByRole("button", { name: "Update" }).click();

  // Held: the line already says 5 x $32, and the summary is busy with Checkout off.
  await expect(page.getByText("$160.00")).toBeVisible();
  await expect(page.getByLabel("Quantity")).toHaveValue("5");
  await expect(summaryOf(page)).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();
  // No stale figure reads as current: the subtotal and the free-shipping sentence say "Updating...".
  const subtotalRow = summaryOf(page).locator("div", { has: page.locator("dt", { hasText: "Subtotal" }) });
  await expect(subtotalRow).toContainText("Updating...");
  // innerText leaves out the invisible old figure, which keeps the row's size.
  expect(await subtotalRow.evaluate((el) => (el as HTMLElement).innerText)).not.toContain("$32.00");
  await expect(summaryOf(page).getByText(before)).toBeHidden();
  // Only the fixed prices of the static paragraph remain readable.
  const readable = await summaryOf(page).evaluate((el) => (el as HTMLElement).innerText);
  const amounts = (readable.match(/\$\d+\.\d{2}/g) ?? []).filter((a) => !["$8.00", "$150.00", "$15.00"].includes(a));
  expect(amounts).toEqual([]);

  release();

  await expect(
    summaryOf(page).getByText(FREE_FOR_ALL ? FREE_FOR_ALL_TEXT : "Your order qualifies for free standard shipping."),
  ).toBeVisible();
  await expect(summaryOf(page).getByText("$160.00").first()).toBeVisible();
  await expect(summaryOf(page).getByText("Updating...")).toHaveCount(0);
  await expect(summaryOf(page)).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("button", { name: "Checkout" })).toBeEnabled();
  await expect(page.getByLabel("Quantity")).toHaveValue("5");
});

test("removing a line hides it at once and it stays gone", async ({ page }) => {
  await addToCart(page, "/products/pocket-tee?color=Navy&size=M");
  await addToCart(page, "/products/classic-tee?color=Black&size=M");
  await page.goto("/cart");
  await expect(page.getByRole("link", { name: "Pocket Tee" })).toBeVisible();
  const release = await holdActions(page);

  await page.getByRole("button", { name: /^Remove.*Pocket Tee/ }).click();

  await expect(page.getByRole("link", { name: "Pocket Tee" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Classic Tee" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();

  release();

  await expect(page.getByRole("button", { name: "Checkout" })).toBeEnabled();
  await expect(page.getByRole("link", { name: "Pocket Tee" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("link", { name: "Pocket Tee" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Classic Tee" })).toBeVisible();
});

test("a refused update ends on what the server says, not the guess", async ({ page }) => {
  const variant = await variantBySku("PT-SAG-XL");
  const stockBefore = variant.stock;
  try {
    await addToCart(page, "/products/pocket-tee?color=Sage&size=XL");
    await page.goto("/cart");
    await setStock(variant.id, 2);
    const release = await holdActions(page);

    await page.getByLabel("Quantity").selectOption("4");
    await page.getByRole("button", { name: "Update" }).click();
    await expect(page.getByText("$128.00")).toBeVisible(); // the guess: 4 x $32
    await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();

    release();

    // The server keeps the quantity but says only 2 are left and blocks Checkout.
    await expect(page.getByText("Only 2 left. Lower the quantity to continue.")).toBeVisible();
    await expect(summaryOf(page)).toHaveAttribute("aria-busy", "false");
    await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();
    await expect(page.getByLabel("Quantity")).toHaveValue("4");
  } finally {
    await setStock(variant.id, stockBefore);
  }
});

test("without JavaScript, update and remove still work", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const withJs = await context.newPage();
  await addToCart(withJs, "/products/pocket-tee?color=Navy&size=M");
  const state = await context.storageState();
  await context.close();

  const plain = await browser.newContext({ baseURL, javaScriptEnabled: false, storageState: state });
  const page = await plain.newPage();
  await page.goto("/cart");
  await page.getByLabel("Quantity").selectOption("3");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByLabel("Quantity")).toHaveValue("3");
  await expect(page.getByText("$96.00").first()).toBeVisible();

  await page.getByRole("button", { name: /^Remove/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your cart is empty" })).toBeVisible();
  await plain.close();
});
