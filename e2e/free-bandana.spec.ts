import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { variantBySku } from "./db";
import { freeShippingForAllActive } from "../src/lib/black-friday";
// Black Friday: until the sale ends every order ships free, so the $150 messages are replaced by one line.
const FREE_FOR_ALL = freeShippingForAllActive();
const FREE_FOR_ALL_TEXT = "Standard shipping is free on every order through Sunday, November 29.";

// Seed data (scripts/seed.ts): the Notch Collar Set is a $68 set in the Men cut; the Alpine Deer Dog
// Bandana is $18 and the Pine & Ornament Dog Bandana is on sale at $15.30 (was $18), both in the Dog cut.
// The cart lives in a cookie, so nothing here changes the database.

const SET = "/products/notch-collar-set?color=Navy&size=M";
const SET_SKU = "NC-NAV-M";
const ALPINE_SKU = "ADDB-ALP-One size";
const PINE_SKU = "PODB-PIN-One size";

const summary = (page: Page) => page.getByRole("complementary", { name: "Order summary" });
const line = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name }) });

async function addToCart(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
}

async function setQuantity(page: Page, name: string, quantity: number) {
  const row = line(page, name);
  await row.getByLabel("Quantity").selectOption(String(quantity));
  await row.getByRole("button", { name: /^Update/ }).click();
  await expect(row.getByLabel("Quantity")).toHaveValue(String(quantity));
}

/** Puts variants straight in the cart cookie (the format cart/cookie.ts reads), for tests that start with a full cart. */
async function seedCart(context: BrowserContext, lines: { sku: string; quantity: number }[]) {
  const cart = await Promise.all(
    lines.map(async ({ sku, quantity }) => ({ variantId: (await variantBySku(sku)).id, quantity })),
  );
  await context.addCookies([{ name: "cart", value: JSON.stringify(cart), url: "http://localhost:" + (process.env.E2E_PORT ?? "3000") }]);
}

const NOT_FREE = /Your cart no longer has two sets, so your bandana is no longer free\./;

test.describe("the offer on the site", () => {
  test("is a quiet line on a set's page, linking to the Dog page, and not on a bandana's page", async ({ page }) => {
    await page.goto(SET);
    const offer = page.getByRole("link", { name: "Buy two sets, and a dog bandana is on us." });
    await expect(offer).toHaveAttribute("href", "/collections/dog");
    // It sits below the Add to cart button.
    const button = await page.getByRole("button", { name: "Add to cart" }).boundingBox();
    const text = await offer.boundingBox();
    expect(text!.y).toBeGreaterThan(button!.y + button!.height);

    await page.goto("/products/alpine-deer-dog-bandana");
    await expect(page.getByRole("heading", { level: 1, name: "Alpine Deer Dog Bandana" })).toBeVisible();
    await expect(page.getByText("a dog bandana is on us")).toHaveCount(0);
  });

  test("is a note at the top of the Dog page that says how it works", async ({ page }) => {
    await page.goto("/collections/dog");
    const note = page.getByText(/Buy two sets, and a dog bandana is on us\./);
    await expect(note).toContainText("Add two sets to your cart, then choose your bandana print there. One free bandana per order.");
    await expect(page.getByRole("link", { name: /Alpine Deer Dog Bandana/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Pine & Ornament Dog Bandana/ })).toBeVisible();
    // Other pages carry no such note.
    await page.goto("/collections/men");
    await expect(page.getByText("One free bandana per order.")).toHaveCount(0);
  });

  test("the Pine & Ornament bandana shows $18.00 crossed out and $15.30; the Alpine Deer one is $18.00", async ({ page }) => {
    await page.goto("/products/pine-and-ornament-dog-bandana");
    const price = page.getByRole("main").locator("p", { has: page.locator("s") }).first();
    await expect(price.locator("s")).toHaveText(/\$18\.00/);
    await expect(price).toContainText("$15.30");

    await page.goto("/products/alpine-deer-dog-bandana");
    await expect(page.getByRole("main").locator("s")).toHaveCount(0);
    await expect(page.getByRole("main").getByText("$18.00").first()).toBeVisible();
    // Same fabric as the pajamas (owner, 2026-11-07), but no flame claim.
    await expect(page.getByRole("main")).toContainText(/viscose from bamboo/i);
    await expect(page.getByRole("main")).not.toContainText(/flame/i);
  });
});

test.describe("the cart", () => {
  test("one set gets a quiet hint; the second set turns it into a choice of prints, and the bandana is $0", async ({ page }) => {
    await addToCart(page, SET);
    await page.goto("/cart");
    await expect(page.getByText("Add one more set for a free dog bandana.")).toBeVisible();
    await expect(page.getByText("You've earned a free dog bandana.")).toHaveCount(0);

    await setQuantity(page, "Notch Collar Set", 2);
    await expect(page.getByRole("heading", { name: "You've earned a free dog bandana." })).toBeVisible();
    await expect(page.getByText("Add one more set for a free dog bandana.")).toHaveCount(0);
    const alpine = page.getByRole("button", { name: "Add Alpine Deer bandana" });
    await expect(alpine).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Pine & Ornament bandana" })).toBeVisible();
    // Big enough to tap.
    expect((await alpine.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await alpine.click();
    await expect(page).toHaveURL(/\/cart$/);
    const row = line(page, "Alpine Deer Dog Bandana");
    await expect(row.getByText("Free with two sets")).toBeVisible();
    await expect(row.locator("s")).toHaveText(/\$18\.00/);
    await expect(row).toContainText("$0.00");
    // Same order and colour as every other sale price: $0.00 in Christmas red, then $18.00 crossed out.
    await expect(row.locator("s")).toHaveCSS("color", "rgb(107, 101, 80)");
    expect((await row.innerText()).replace(/\s+/g, " ")).toMatch(/1 at Free: \$0\.00 Regular price \$18\.00/);
    const free = row.locator("span", { hasText: /^\s*Free:?\s*\$0\.00$/ }).first();
    await expect(free).toHaveCSS("color", "rgb(165, 40, 43)");
    // The invitation goes away once a bandana is in the cart; the total is the two sets alone.
    await expect(page.getByText("You've earned a free dog bandana.")).toHaveCount(0);
    await expect(summary(page).locator("div", { has: page.getByText("Subtotal", { exact: true }) }).last()).toContainText("$136.00");
    await expect(page.getByText(NOT_FREE)).toHaveCount(0);
  });

  test("a warning notice and a Remove bandana button appear when the cart drops below two sets", async ({ page, context }) => {
    // The bandana is added with the cart's own button: the cart actions are what remember it was free.
    await seedCart(context, [{ sku: SET_SKU, quantity: 2 }]);
    await page.goto("/cart");
    await page.getByRole("button", { name: "Add Alpine Deer bandana" }).click();
    await expect(line(page, "Alpine Deer Dog Bandana").getByText("Free with two sets")).toBeVisible();

    await setQuantity(page, "Notch Collar Set", 1);
    const notice = page.getByRole("status").filter({ hasText: NOT_FREE });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("It is now $18.00.");
    // The line is back at the regular price, and the hint about the second set shows too.
    const row = line(page, "Alpine Deer Dog Bandana");
    await expect(row.getByText("Free with two sets")).toHaveCount(0);
    await expect(summary(page).locator("div", { has: page.getByText("Subtotal", { exact: true }) }).last()).toContainText("$86.00");
    await expect(page.getByText("Add one more set for a free dog bandana.")).toBeVisible();

    // It stays when the cart changes in other ways, and goes when they requalify.
    await setQuantity(page, "Notch Collar Set", 2);
    await expect(notice).toHaveCount(0);
    await expect(row.getByText("Free with two sets")).toBeVisible();

    await setQuantity(page, "Notch Collar Set", 1);
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "Remove bandana" }).click();
    await expect(page.getByText(NOT_FREE)).toHaveCount(0);
    await expect(line(page, "Alpine Deer Dog Bandana")).toHaveCount(0);
    await expect(line(page, "Notch Collar Set")).toBeVisible();
  });

  test("removing a set entirely shows the notice too, and emptying the cart clears it", async ({ page, context }) => {
    await seedCart(context, [{ sku: SET_SKU, quantity: 2 }]);
    await page.goto("/cart");
    await page.getByRole("button", { name: "Add Alpine Deer bandana" }).click();
    await expect(line(page, "Alpine Deer Dog Bandana").getByText("Free with two sets")).toBeVisible();
    await page.getByRole("button", { name: /^Remove Notch Collar Set/ }).click();
    await expect(page.getByText(NOT_FREE)).toBeVisible();
    await page.getByRole("button", { name: /^Remove Alpine Deer Dog Bandana/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Your cart is empty" })).toBeVisible();

    // A bandana added later to a cart that never qualified gets no notice.
    await addToCart(page, "/products/alpine-deer-dog-bandana");
    await page.goto("/cart");
    await expect(page.getByText(NOT_FREE)).toHaveCount(0);
    await expect(line(page, "Alpine Deer Dog Bandana")).toContainText("$18.00");
  });

  test("a shopper with one set who just adds a bandana pays full price and sees no notice", async ({ page }) => {
    await addToCart(page, SET);
    await addToCart(page, "/products/alpine-deer-dog-bandana");
    await page.goto("/cart");
    await expect(page.getByText(NOT_FREE)).toHaveCount(0);
    await expect(line(page, "Alpine Deer Dog Bandana")).toContainText("$18.00");
    await expect(line(page, "Alpine Deer Dog Bandana").getByText("Free with two sets")).toHaveCount(0);
    await expect(page.getByText("Add one more set for a free dog bandana.")).toBeVisible();
  });

  test("four sets still give one free bandana; three bandanas show one free and two at the regular price", async ({ page, context }) => {
    await seedCart(context, [
      { sku: SET_SKU, quantity: 4 },
      { sku: ALPINE_SKU, quantity: 3 },
    ]);
    await page.goto("/cart");
    const row = line(page, "Alpine Deer Dog Bandana");
    await expect(row.getByText("Free with two sets")).toHaveCount(1);
    // The price charged ($0.00, red) comes first, then the regular price crossed out.
    await expect(row).toContainText(/1 at.*\$0\.00.*\$18\.00/);
    await expect(row).toContainText(/2 at\s+\$18\.00 each/);
    // Line total: two paid bandanas.
    await expect(row.getByText("$36.00", { exact: true })).toBeVisible();
    // Four sets ($272) + $36 = $308.
    await expect(summary(page).locator("div", { has: page.getByText("Subtotal", { exact: true }) }).last()).toContainText("$308.00");
  });

  test("two bandanas alone earn nothing", async ({ page, context }) => {
    await seedCart(context, [{ sku: ALPINE_SKU, quantity: 2 }]);
    await page.goto("/cart");
    await expect(line(page, "Alpine Deer Dog Bandana").getByText("Free with two sets")).toHaveCount(0);
    await expect(summary(page).locator("div", { has: page.getByText("Subtotal", { exact: true }) }).last()).toContainText("$36.00");
    await expect(page.getByText(/earned a free dog bandana/)).toHaveCount(0);
  });

  test("the sale bandana is shown at its sale price, and the free one is the most expensive", async ({ page, context }) => {
    await seedCart(context, [
      { sku: SET_SKU, quantity: 2 },
      { sku: PINE_SKU, quantity: 1 },
      { sku: ALPINE_SKU, quantity: 1 },
    ]);
    await page.goto("/cart");
    const pine = line(page, "Pine & Ornament Dog Bandana");
    await expect(pine.locator("s")).toHaveText(/\$18\.00/);
    await expect(pine).toContainText("$15.30");
    await expect(pine.getByText("Free with two sets")).toHaveCount(0);
    await expect(line(page, "Alpine Deer Dog Bandana").getByText("Free with two sets")).toBeVisible();
    // $136 + $15.30
    await expect(summary(page).locator("div", { has: page.getByText("Subtotal", { exact: true }) }).last()).toContainText("$151.30");
  });

  test("the free line counts for nothing toward free shipping", async ({ page, context }) => {
    // Two sets are $136: over the line on their own. Use a cheaper cart to see the bandana add nothing.
    await seedCart(context, [
      { sku: "PT-NAV-M", quantity: 2 }, // two $32 Pocket Tees are also sets
      { sku: ALPINE_SKU, quantity: 1 },
    ]);
    await page.goto("/cart");
    await expect(line(page, "Alpine Deer Dog Bandana").getByText("Free with two sets")).toBeVisible();
    // $64 charged: not free shipping, $86 away.
    await expect(
      summary(page).getByText(FREE_FOR_ALL ? FREE_FOR_ALL_TEXT : /Add \$86\.00 more for free standard shipping/),
    ).toBeVisible();
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the choice, the free price and the notice all work with plain forms", async ({ page, context }) => {
    await seedCart(context, [{ sku: SET_SKU, quantity: 2 }]);
    await page.goto("/cart");
    await page.getByRole("button", { name: "Add Alpine Deer bandana" }).click();
    const row = line(page, "Alpine Deer Dog Bandana");
    await expect(row.getByText("Free with two sets")).toBeVisible();

    await line(page, "Notch Collar Set").getByLabel("Quantity").selectOption("1");
    await line(page, "Notch Collar Set").getByRole("button", { name: /^Update/ }).click();
    await expect(page.getByText(NOT_FREE)).toBeVisible();
    await page.getByRole("button", { name: "Remove bandana" }).click();
    await expect(line(page, "Alpine Deer Dog Bandana")).toHaveCount(0);
    await expect(page.getByText(NOT_FREE)).toHaveCount(0);
  });
});
