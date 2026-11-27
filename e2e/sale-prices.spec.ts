import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { deleteTestDiscountCode, insertTestDiscountCode } from "./db";
import { devAuthEnabled } from "./env";
import { freeShippingForAllActive } from "../src/lib/black-friday";
// Black Friday: until the sale ends every order ships free, so the $150 messages are replaced by one line.
const FREE_FOR_ALL = freeShippingForAllActive();
const FREE_FOR_ALL_TEXT = "Standard shipping is free on every order through Sunday, November 29.";

// Seed data (scripts/seed.ts): the Pine & Ornament Women's Set is on sale ($91.80, was $108) and
// every product in that print is too; the Pocket Tee is $32 and not on sale.

const SALE_SET = "/products/pine-and-ornament-womens-set?color=Pine%20%26%20Ornament&size=M";
const TEE = "/products/pocket-tee?color=Navy&size=M";

const RED = "rgb(165, 40, 43)"; // christmas-red
const STONE = "rgb(107, 101, 80)"; // stone

/** The sale price element then the crossed-out one inside a price line, in page order. */
async function expectActualThenCrossed(line: Locator, actual: RegExp, original: RegExp) {
  const struck = line.locator("s");
  await expect(struck).toHaveText(original);
  // The charged price is the red element just before the <s>, so it sits on the left.
  const red = line.locator("span.text-christmas-red");
  await expect(red).toHaveText(actual);
  await expect(red).toHaveCSS("color", RED);
  await expect(struck).toHaveCSS("color", STONE);
  expect(await struck.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("line-through");
  const order = await line.evaluate((el) => {
    const r = el.querySelector("span.text-christmas-red")!;
    const s = el.querySelector("s")!;
    return r.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING ? "actual-first" : "original-first";
  });
  expect(order).toBe("actual-first");
  const [redBox, structBox] = [await red.boundingBox(), await struck.boundingBox()];
  expect(redBox!.x).toBeLessThan(structBox!.x);
}

test("a sale price shows the price charged in red, then the original crossed out", async ({ page }) => {
  await page.goto(SALE_SET);
  const price = page.getByRole("main").locator("p", { has: page.locator("s") }).first();
  await expect(price).toContainText("$108.00");
  await expect(price).toContainText("$91.80");
  // Screen readers get words, not two bare numbers: "Sale price $91.80 Original price $108.00".
  await expect(price.getByText("Original price")).toBeAttached();
  await expect(price.getByText("Sale price")).toBeAttached();
  await expectActualThenCrossed(price, /\$91\.80/, /\$108\.00/);
  // Actual price first, original second, in the page order.
  expect((await price.innerText()).replace(/\s+/g, " ")).toMatch(/Sale price \$91\.80 Original price \$108\.00/);
  // Plain wording, no sales-speak.
  await expect(page.getByRole("main")).not.toContainText(/\b(only|just|steal)\b \$/i);
});

test("the product page keeps the sale price when a size is chosen, and the cart charges it", async ({ page }) => {
  await page.goto("/products/pine-and-ornament-womens-set");
  // The radios are visually hidden; click the visible label like a shopper would.
  await page.locator("label", { hasText: /^M$/ }).click();
  await expect(page).toHaveURL(/size=M/);
  const price = page.getByRole("main").locator("p", { has: page.locator("s") }).first();
  await expect(price).toContainText("$91.80");
  await expectActualThenCrossed(price, /\$91\.80/, /\$108\.00/);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  await page.goto("/cart");
  // Cart lines show the sale like everywhere else, and the line is charged the sale price.
  const line = page.getByRole("main").getByRole("listitem").first();
  await expect(line.locator("s")).toHaveText(/\$108\.00/);
  await expect(line).toContainText("$91.80");
  await expectActualThenCrossed(line.locator("p", { has: page.locator("s") }).first(), /\$91\.80/, /\$108\.00/);
  await expect(page.getByRole("complementary", { name: "Order summary" }).getByText("$91.80").first()).toBeVisible();
});

test("a card in the shop shows the sale the same way", async ({ page }) => {
  await page.goto("/collections/all?print=pine-and-ornament");
  const card = page.getByRole("link", { name: /Pine & Ornament Men's Set/ });
  await expect(card.locator("s")).toHaveText(/\$108/);
  await expectActualThenCrossed(card, /\$91\.80/, /\$108/);
  expect((await card.innerText()).replace(/\s+/g, " ")).toMatch(/\$91\.80 Original price \$108/);
});

test("a card keeps the same order in search results and in the family set on the product page", async ({ page }) => {
  await page.goto("/search?q=pine");
  const card = page.getByRole("link", { name: /Pine & Ornament Men's Set/ });
  await expectActualThenCrossed(card, /\$91\.80/, /\$108/);

  await page.goto("/products/pine-and-ornament-womens-set");
  const tile = page.locator('section[aria-labelledby="set-heading"] a', { has: page.locator("s") }).first();
  await expectActualThenCrossed(tile, /\$\d/, /\$\d/);
});

test("a full price stays plain: no red, nothing crossed out", async ({ page }) => {
  await page.goto("/products/pocket-tee");
  const main = page.getByRole("main");
  await expect(main.locator("s")).toHaveCount(0);
  await expect(main.locator("span.text-christmas-red")).toHaveCount(0);
});

test("on the home Olive band the sale price sits in a Warm White pill, so red and Stone stay readable", async ({ page }) => {
  await page.goto("/");
  const band = page.locator('section[aria-labelledby="print-pine-and-ornament"]');
  const line = band.locator("p", { has: page.locator("s") });
  await expectActualThenCrossed(line, /\$91\.80/, /\$108/);
  await expect(line).toHaveCSS("background-color", "rgb(251, 248, 241)");
  await expect(line.locator("span.text-christmas-red")).toHaveCSS("color", RED);
});

test.describe("the Gift Guide link", () => {
  test("is first in the header, in lemon on the dark navbar, and opens the shop on the Pine & Ornament print", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/about");
    const nav = page.getByRole("navigation", { name: "Shop" });
    const link = nav.getByRole("link", { name: "Gift Guide - 15% Off" });
    await expect(nav.getByRole("link").first()).toHaveText("Gift Guide - 15% Off");
    await expect(link).toHaveAttribute("href", "/collections/all?print=pine-and-ornament");
    expect(await link.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(238, 208, 132)");
    // The footer does not carry it.
    await expect(page.getByRole("contentinfo").getByText("Gift Guide")).toHaveCount(0);

    await link.click();
    await expect(page).toHaveURL(/\/collections\/all\?print=pine-and-ornament$/);
    await expect(page.getByRole("link", { name: "Pine & Ornament", exact: true })).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("link", { name: "All", exact: true })).not.toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("link", { name: /Pine & Ornament Women's Set/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Pocket Tee/ })).toHaveCount(0);
  });

  test("is first in the phone menu, in red", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/about");
    await page.getByRole("button", { name: "Open menu" }).click();
    const menu = page.getByRole("navigation", { name: "Menu" });
    const link = menu.getByRole("link").first();
    await expect(link).toHaveText("Gift Guide - 15% Off");
    await expect(link).toHaveAttribute("href", "/collections/all?print=pine-and-ornament");
    expect(await link.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(165, 40, 43)");
  });
});

test.describe("the header at every width", () => {
  for (const width of [320, 375, 390, 768, 1023, 1024, 1100, 1280, 1440, 1536, 1920]) {
    test(`nothing overlaps, wraps or scrolls sideways at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/about");
      const header = page.locator("header").first();

      const rects = await header.evaluate((el) => {
        const box = (node: Element) => {
          const r = node.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
        };
        const logo = el.querySelector('a[aria-label="Mon Mon, home"]')!;
        const shopNav = el.querySelector('nav[aria-label="Shop"]')!;
        const visible = (node: Element) => getComputedStyle(node).display !== "none";
        return {
          logo: box(logo),
          iconNav: box(el.querySelector('nav[aria-label="Account and cart"]')!),
          menuButton: el.querySelector('button[aria-controls="mobile-menu"]')
            ? { ...box(el.querySelector('button[aria-controls="mobile-menu"]')!), shown: visible(el.querySelector('button[aria-controls="mobile-menu"]')!.parentElement!) }
            : null,
          shopNavShown: visible(shopNav),
          links: visible(shopNav)
            ? [...shopNav.querySelectorAll(":scope > ul > li")].map((li) => ({ text: li.textContent, ...box(li) }))
            : [],
          docWidth: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        };
      });

      expect(rects.docWidth).toBeLessThanOrEqual(rects.viewport);
      // The logo never touches the icons or the menu button.
      expect(rects.logo.right).toBeLessThanOrEqual(rects.iconNav.left);
      if (rects.menuButton?.shown) expect(rects.menuButton.right).toBeLessThanOrEqual(rects.logo.left);

      if (width >= 1024) {
        expect(rects.shopNavShown).toBe(true);
        expect(rects.links).toHaveLength(8);
        // One line each: every link is as tall as the shortest one, and none sits beside or over the logo.
        const heights = rects.links.map((l) => l.height);
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(2);
        expect(Math.max(...heights)).toBeLessThan(60);
        for (const link of rects.links) {
          expect(link.left).toBeGreaterThanOrEqual(0);
          expect(link.right).toBeLessThanOrEqual(rects.viewport);
          expect(link.top).toBeGreaterThanOrEqual(rects.logo.bottom - 1);
        }
        // Left to right with a gap, never over one another.
        for (let i = 1; i < rects.links.length; i++) {
          expect(rects.links[i].left).toBeGreaterThanOrEqual(rects.links[i - 1].right);
        }
      } else {
        expect(rects.shopNavShown).toBe(false);
        expect(rects.menuButton?.shown).toBe(true);
      }
    });
  }
});

// Codes are seeded straight into the database, so nothing here talks to Stripe. The signed-in
// tests need the dev sign-in override (promo codes need an account).
test.describe("discount codes and sale items", () => {
  test.skip(!devAuthEnabled, "Needs the dev sign-in override (DEV_AUTH_USER) under `next dev`.");

  const run = randomUUID().slice(0, 6).toUpperCase();
  const codeIds: number[] = [];
  test.afterAll(async () => {
    for (const id of codeIds) await deleteTestDiscountCode(id);
  });

  async function seedCode(suffix: string, kind: "promo" | "store_credit", extra: { percentOff?: number; amountOffCents?: number }) {
    const code = `E2ESALE${run}${suffix}`;
    codeIds.push(await insertTestDiscountCode({ code, kind, ...extra }));
    return code;
  }

  async function addToCart(page: Page, path: string) {
    await page.goto(path);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  }

  const summary = (page: Page) => page.getByRole("complementary", { name: "Order summary" });
  async function apply(page: Page, code: string) {
    await summary(page).getByLabel("Discount code").fill(code);
    await summary(page).getByRole("button", { name: "Apply" }).click();
  }

  test("an all-sale cart takes a promo code, with no sale warning", async ({ page }) => {
    const code = await seedCode("A", "promo", { percentOff: 10 });
    await addToCart(page, SALE_SET);
    await page.goto("/cart");
    await apply(page, code);
    await expect(summary(page).getByText(`${code}: 10% off`)).toBeVisible();
    await expect(summary(page).getByText("Discount codes don't apply to items already on sale.")).toHaveCount(0);
    await expect(summary(page).getByRole("button", { name: /^Remove discount code/ })).toBeVisible();
    // 10% of the $91.80 sale set.
    const discountRow = summary(page).locator("div", { has: page.getByText("Discount", { exact: true }) }).last();
    await expect(discountRow).toContainText("-$9.18");
  });

  test("a mixed cart takes the code off every item, sale items included", async ({ page }) => {
    const code = await seedCode("M", "promo", { percentOff: 15 });
    await addToCart(page, SALE_SET);
    await addToCart(page, TEE);
    await addToCart(page, TEE);
    await page.goto("/cart");
    // $91.80 sale + 2 x $32.00 tee = $155.80, free standard shipping.
    await expect(
      summary(page).getByText(FREE_FOR_ALL ? FREE_FOR_ALL_TEXT : "Your order qualifies for free standard shipping."),
    ).toBeVisible();

    await apply(page, code);
    await expect(summary(page).getByText(`${code}: 15% off`)).toBeVisible();
    await expect(summary(page).getByText("It doesn't apply to the items already on sale.")).toHaveCount(0);
    // 15% of the whole $155.80 cart: $23.37.
    const discountRow = summary(page).locator("div", { has: page.getByText("Discount", { exact: true }) }).last();
    await expect(discountRow).toContainText("-$23.37");
    // $155.80 - $23.37 = $132.43: under the $150 line, so standard shipping is charged and the message says so.
    if (FREE_FOR_ALL) {
      await expect(summary(page).getByText(FREE_FOR_ALL_TEXT)).toBeVisible();
    } else {
      await expect(summary(page).getByText(/Standard shipping is \$8\.00/)).toBeVisible();
      await expect(summary(page).getByText(/You're \$17\.57 away/)).toBeVisible();
    }
  });

  test("a store credit code still covers the whole cart, sale items included", async ({ page }) => {
    const code = await seedCode("C", "store_credit", { amountOffCents: 1000 });
    await addToCart(page, SALE_SET);
    await page.goto("/cart");
    await apply(page, code);
    await expect(summary(page).getByText(`${code}: $10.00 off`)).toBeVisible();
    const discountRow = summary(page).locator("div", { has: page.getByText("Discount", { exact: true }) }).last();
    await expect(discountRow).toContainText("-$10.00");
  });

  test("a code stays applied when the cart becomes all sale", async ({ page }) => {
    const code = await seedCode("X", "promo", { percentOff: 10 });
    await addToCart(page, SALE_SET);
    await addToCart(page, TEE);
    await page.goto("/cart");
    await apply(page, code);
    await expect(summary(page).getByText(`${code}: 10% off`)).toBeVisible();

    // Take the full-price tee out: only the sale item is left, and the code still covers it.
    await page.getByRole("button", { name: /^Remove Pocket Tee/ }).click();
    await expect(summary(page).getByText("Discount codes don't apply to items already on sale.")).toHaveCount(0);
    const discountRow = summary(page).locator("div", { has: page.getByText("Discount", { exact: true }) }).last();
    await expect(discountRow).toContainText("-$9.18");
  });
});
