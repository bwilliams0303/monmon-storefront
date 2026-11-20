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
    expect(html, path).not.toMatch(/Center St|84057|#100|Orem/i);
  }
  await page.goto("/policies/terms");
  await expect(page.getByText(/mailing address|write to us at/i)).toHaveCount(0);
});

test("terms explains the dog bandana and discount codes on sale items, with no placeholders left", async ({ page }) => {
  await page.goto("/policies/terms");
  const bandana = page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Complimentary dog bandana" }) });
  await expect(bandana).toContainText("at least two full pajama sets");
  await expect(bandana).toContainText("one bandana per order");
  await expect(bandana).toContainText("no cash or store credit value");
  const codes = page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Discount codes and sale items" }) });
  await expect(codes).toContainText("Discount codes work on sale items too");
  await expect(codes).toContainText("crossed-out original price");
  await expect(codes).not.toContainText("don't apply");
  await expect(codes).toContainText("Store credit works like a payment");
  for (const path of ["/policies/terms", "/policies/privacy"]) {
    await page.goto(path);
    await expect(page.getByText("Mon Mon LLC").first()).toBeVisible();
    await expect(page.getByText("Effective November 10, 2026")).toBeVisible();
    expect(await page.getByRole("article").innerText(), path).not.toMatch(/Orem|mailing address|PO Box/i);
  }
  await page.goto("/policies/terms");
  await expect(page.getByText("courts of Utah County, Utah")).toBeVisible();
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

test("shipping policy and terms say free standard shipping counts after discounts, and express is always charged", async ({ page }) => {
  for (const path of ["/policies/shipping", "/policies/terms"]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toContainText(
      /after any discount or store-credit code and before tax and shipping, is \$150\.00 or more/,
    );
    await expect(page.getByRole("main")).toContainText(/standard shipping is \$8\.00/);
    await expect(page.getByRole("main")).toContainText(/express/i);
  }
});

test("shipping policy lists both services, delivery times and the Christmas dates", async ({ page }) => {
  await page.goto("/policies/shipping");
  const main = page.getByRole("main");
  await expect(main).toContainText("USPS Ground Advantage, $8.00");
  await expect(main).toContainText("USPS Priority Mail, $15.00");
  await expect(main).toContainText("2 to 5 business days");
  await expect(main).toContainText("1 to 3 business days");
  await expect(main).toContainText("Express shipping is always $15.00, even when standard shipping is free");
  await expect(main).toContainText("not guarantees");
  await expect(main).toContainText("order by Dec 14 with standard shipping or Dec 18 with express shipping");
  await expect(main).not.toContainText("[");
});

test("terms describe the one-time welcome code and email retention", async ({ page }) => {
  await page.goto("/policies/terms");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: "Welcome offer" })).toBeVisible();
  await expect(main).toContainText("one-time code for 10% off one order");
  await expect(main).toContainText("one code per email address, ever");
  await expect(main).toContainText(/differ only by a "\+" tag/);
  await expect(main).toContainText("scrambled (one-way hashed) record of the email address");
  await expect(main).toContainText("removes you from our newsletter list");
  await expect(main.locator('a[href="/contact?topic=account"]').first()).toBeVisible();
});

test("terms and privacy say creating an account joins the email list, and that you can unsubscribe", async ({ page }) => {
  await page.goto("/policies/terms");
  await expect(page.getByRole("main")).toContainText(
    "Creating an account also signs you up for our newsletter, marketing emails and updates. You can unsubscribe at any time without deleting your account.",
  );
  await page.goto("/policies/privacy");
  const main = page.getByRole("main");
  await expect(main).toContainText("to people who joined our list or created an account");
  await expect(main).toContainText("Every marketing email will have an unsubscribe link");
  await expect(main).toContainText("receipts, shipping updates, password and sign-in codes, return labels");
  await expect(main).not.toContainText("only if you joined our list");
});

test("privacy policy explains the email record kept for the welcome offer", async ({ page }) => {
  await page.goto("/policies/privacy");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: "Welcome offer and the email record we keep" })).toBeVisible();
  await expect(main).toContainText("scrambled (one-way hashed) record of the email address");
  await expect(main).toContainText("fraud and abuse prevention");
});

test("returns policy: we approve every return, then email a prepaid label at no cost", async ({ page }) => {
  await page.goto("/policies/returns");
  const main = page.getByRole("main");
  await expect(main).toContainText("We review and approve every return first");
  await expect(main).toContainText("email you a prepaid return label");
  await expect(main).toContainText("It costs you nothing");
  await expect(main).toContainText("send anything back before we approve it");
  await expect(main).toContainText("refunded as store credit");
  await expect(main).not.toContainText("You pay the postage");
});

test("privacy policy names Sentry for error reports and still says there are no analytics tools", async ({ page }) => {
  await page.goto("/policies/privacy");
  const article = page.getByRole("article");
  await expect(article).toContainText("Sentry:");
  await expect(article).toContainText("we do not send your IP address or record what you do on the site");
  await expect(article).toContainText("We do not use analytics tools, advertising trackers or social media pixels on this site.");
});
