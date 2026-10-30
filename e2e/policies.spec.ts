import { expect, test } from "@playwright/test";

const pages = [
  ["privacy", "/policies/privacy", "Privacy policy"],
  ["cookies", "/policies/cookies", "Cookie policy"],
  ["terms", "/policies/terms", "Terms of service"],
  ["returns", "/policies/returns", "Returns & refunds"],
  ["shipping", "/policies/shipping", "Shipping policy"],
  ["accessibility", "/policies/accessibility", "Accessibility statement"],
] as const;

for (const [name, path, title] of pages) {
  test(`${name} policy loads with its heading`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(title));
  });
}

test("cookie policy lists the cookies the site sets", async ({ page }) => {
  await page.goto("/policies/cookies");
  const table = page.getByRole("table", { name: "Cookies set by this site" });
  for (const name of ["cart", "pending_checkout", "mm_id", "mm_refresh", "mm_auth_tx"]) {
    await expect(table.getByRole("rowheader", { name, exact: true })).toBeVisible();
  }
});

test("no policy page shows the business street address", async ({ page }) => {
  for (const path of ["/policies/terms", "/policies/returns", "/policies/shipping", "/policies/privacy", "/about", "/contact"]) {
    await page.goto(path);
    const html = await page.content();
    expect(html, path).not.toMatch(/Center St|84057|#100/i);
  }
  await page.goto("/policies/terms");
  await expect(page.getByText(/mailing address|write to us at/i)).toHaveCount(0);
});

test("terms has a reviews section to link to", async ({ page }) => {
  await page.goto("/policies/terms#reviews");
  await expect(page.locator("section#reviews").getByRole("heading", { level: 2, name: "Reviews" })).toBeVisible();
});

test("privacy policy covers deletion requests, Do Not Track and children", async ({ page }) => {
  await page.goto("/policies/privacy");
  for (const heading of ["Do Not Track", "Seeing, fixing and deleting your information", "Children", "Cookies"]) {
    await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "cookie policy" })).toHaveAttribute("href", "/policies/cookies");
});

test("footer links every policy, shows no unfilled placeholder and no address", async ({ page }) => {
  await page.goto("/policies/privacy");
  const footer = page.getByRole("contentinfo");
  for (const [label, href] of [
    ["Shipping", "/policies/shipping"],
    ["Exchanges", "/policies/returns"],
    ["Fabric & Care", "/help/fabric-care"],
    ["Size Guide", "/help/size-guide"],
    ["Privacy", "/policies/privacy"],
    ["Cookies", "/policies/cookies"],
    ["Terms", "/policies/terms"],
    ["Accessibility", "/policies/accessibility"],
  ] as const) {
    await expect(footer.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
  }
  // The legal name is still a [placeholder], so the store name stands in until the owner fills it
  // in (src/lib/policies/business-facts.ts). Help goes through the contact form, never an address.
  await expect(footer.getByRole("link", { name: "Contact", exact: true })).toHaveAttribute("href", "/contact");
  await expect(footer.getByText(/© \d{4} Mon Mon/)).toBeVisible();
  await expect(footer.getByText(/\[/)).toHaveCount(0);
  await expect(footer.locator('a[href^="mailto:"]')).toHaveCount(0);
  await expect(footer.getByText(/Orem|Utah|mailing address/i)).toHaveCount(0);
});

test("policies point to the contact form and never show an email address", async ({ page }) => {
  for (const [path, topic] of [
    ["/policies/returns", "returns"],
    ["/policies/shipping", "shipping"],
    ["/policies/privacy", "account"],
    ["/policies/accessibility", "other"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("main").locator(`a[href="/contact?topic=${topic}"]`).first()).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
    await expect(page.getByText(/\[contact email\]|@wearmonmon\.com/)).toHaveCount(0);
  }
});

test("the header Help menu opens, lists the help pages and closes on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const button = page.getByRole("banner").getByRole("button", { name: "Help" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const menu = page.locator("#help-menu");
  await expect(menu.getByRole("link", { name: "Size Guide" })).toHaveAttribute("href", "/help/size-guide");
  await expect(menu.getByRole("link", { name: "Fabric & Care" })).toHaveAttribute("href", "/help/fabric-care");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
});
