import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { deleteTestOrder, insertTestOrder } from "./db";
import { devAuthEnabled, devAuthIsAdmin } from "./env";

// Automated WCAG 2.0/2.1 A and AA scan (axe-core) of the storefront, the account page and the
// admin. Automated checks cover about a third of WCAG; keyboard.spec-style checks are in
// e2e/a11y-keyboard.spec.ts and the colour pairs in src/lib/design/contrast.test.ts.

// Also: WCAG 2.2 AA (target size: 24x24px) and axe best practices (heading order, one h1,
// landmarks, unique landmark names).
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/**
 * Selectors axe skips because the area belongs to another branch (see the a11y audit report).
 * Keep this empty if you can. Each entry needs a TODO naming who owns the fix.
 */
const EXCLUDED: string[] = [];

// The first visit to each page compiles it under `next dev`; give a scan room.
test.beforeEach(() => {
  test.setTimeout(90_000);
});

async function scan(page: Page, options: { disable?: string[]; exclude?: string[] } = {}) {
  // Let fonts and images settle so contrast is computed against the final styles.
  await page.waitForLoadState("networkidle");
  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS).disableRules(options.disable ?? []);
  for (const selector of [...EXCLUDED, ...(options.exclude ?? [])]) builder.exclude(selector);
  const { violations } = await builder.analyze();
  const summary = violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n` +
      v.nodes
        .slice(0, 4)
        .map((n) => `    ${n.target.join(" ")}\n      ${n.failureSummary?.split("\n").slice(1).join(" ")}`)
        .join("\n"),
  );
  expect(summary, `axe violations on ${page.url()}`).toEqual([]);
}

const storefront = [
  ["home", "/"],
  ["shop all", "/collections/all"],
  ["audience collection", "/collections/women"],
  ["print collection", "/collections/essentials"],
  ["product page", "/products/classic-tee"],
  ["product page, set", "/products/little-lounge-set"],
  ["empty cart", "/cart"],
  ["search with results", "/search?q=tee"],
  ["search without results", "/search?q=zzzzqqqq"],
  ["about", "/about"],
  ["in the details", "/details"],
  ["privacy policy", "/policies/privacy"],
  ["returns policy", "/policies/returns"],
  ["shipping policy", "/policies/shipping"],
  ["terms", "/policies/terms"],
  ["forgot password", "/auth/forgot"],
  ["not found", "/this-page-does-not-exist"],
] as const;

for (const [name, path] of storefront) {
  test(`axe: ${name}`, async ({ page }) => {
    await page.goto(path);
    await scan(page);
  });
}

test("axe: sign-in entry page", async ({ page }) => {
  // With the dev sign-in override on, /auth/login redirects away; run with DEV_AUTH_USER= to scan it.
  test.skip(devAuthEnabled, "The dev sign-in override skips the sign-in page.");
  await page.goto("/auth/login");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await scan(page);
});

test("axe: cart with an item", async ({ page }) => {
  await page.goto("/products/pocket-tee?color=Navy&size=M");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  await page.goto("/cart");
  await expect(page.getByRole("button", { name: "Checkout" })).toBeVisible();
  await scan(page);
});

// The same pages in the phone layout (menu button, swipeable photos, stacked filters).
for (const [name, path] of [
  ["home", "/"],
  ["shop all", "/collections/all"],
  ["product page", "/products/classic-tee"],
  ["product page, set", "/products/little-lounge-set"],
  ["search", "/search?q=tee"],
  ["about", "/about"],
  ["in the details", "/details"],
] as const) {
  test(`axe: ${name} on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path);
    await scan(page);
  });
}

test("axe: Sort menu open", async ({ page }) => {
  await page.goto("/collections/all");
  await page.getByRole("button", { name: /^Sort/ }).click();
  await scan(page);
});

test("axe: product accordions open", async ({ page }) => {
  await page.goto("/products/classic-tee");
  await page.getByRole("button", { name: "Shipping & returns" }).click();
  await scan(page);
});

test("axe: home with the mobile menu open", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  // The page behind an open menu is inert (hidden from assistive tech) on purpose, so axe sees no
  // main landmark or h1 there; every other rule still applies.
  await scan(page, { disable: ["landmark-one-main", "page-has-heading-one", "region"] });
});

test.describe("orders", () => {
  const created: number[] = [];
  test.afterAll(async () => {
    for (const id of created) await deleteTestOrder(id);
  });

  async function makeOrder() {
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "A11y Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 2 }],
    });
    created.push(order.id);
    return order;
  }

  test("axe: guest order page", async ({ page }) => {
    const order = await makeOrder();
    await page.goto(`/orders/${order.viewToken}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page);
  });

  test("axe: admin order detail", { tag: "@dev-auth" }, async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true under `next dev`.");
    const order = await makeOrder();
    await page.goto(`/admin/orders/${order.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page);
  });
});

test.describe("signed in", { tag: "@dev-auth" }, () => {
  test("axe: account page", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    await page.goto("/account");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page);
  });

  const adminPages = [
    ["dashboard", "/admin"],
    ["orders list", "/admin/orders?filter=all"],
    ["products list", "/admin/products"],
    ["new product", "/admin/products/new"],
    ["collections", "/admin/collections"],
    ["discounts", "/admin/discounts"],
    ["packages", "/admin/packages"],
    ["subscribers", "/admin/subscribers"],
    ["emails", "/admin/emails"],
  ] as const;

  for (const [name, path] of adminPages) {
    test(`axe: admin ${name}`, async ({ page }) => {
      test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true under `next dev`.");
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // The email previews are sandboxed iframes (no scripts), which axe cannot enter; the
      // iframes have titles, and the email markup itself is checked by hand in the report.
      await scan(page, { exclude: path === "/admin/emails" ? ["iframe[sandbox]"] : [] });
    });
  }

  test("axe: admin product edit", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true under `next dev`.");
    await page.goto("/admin/products");
    await page.getByRole("link", { name: /Classic Tee/ }).first().click();
    await expect(page).toHaveURL(/\/admin\/products\/\d+/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page);
  });

  test("axe: admin orders list with orders selected and the Actions menu open", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true under `next dev`.");
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "A11y Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    try {
      await page.goto(`/admin/orders?filter=all&q=MM-${order.id}`);
      await page.getByRole("checkbox", { name: "Select all orders on this page" }).check();
      await page.getByRole("button", { name: /Actions/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await scan(page);
      await page.getByRole("menuitem", { name: "Set package..." }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await scan(page);
    } finally {
      await deleteTestOrder(order.id);
    }
  });
});
