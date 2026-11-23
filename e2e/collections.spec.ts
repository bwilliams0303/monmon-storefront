import { expect, test } from "@playwright/test";

// Seed data (scripts/seed.ts): Women = Pocket Tee ($32, Blossom), Crewneck Sweatshirt ($54,
// Alpine Deer) and the Pine & Ornament Women's Set ($91.80, on sale); Men = Everyday Hoodie,
// Notch Collar Set, the Blossom Men's Set and the Pine & Ornament Men's Set; adult sizes S, M, L, XL.
// Kids = Little Lounge Set and the Alpine Deer and Pine & Ornament Kids Sets in 2T–5T; Baby = Zip
// Romper and the Blossom, Alpine Deer and Pine & Ornament Baby Rompers in 0–24M. Dog = a
// bandana in each print (one size). 18 active products in all.

test("a print chip filters the audience page", async ({ page }) => {
  await page.goto("/collections/women");
  await expect(page.getByRole("heading", { level: 1, name: "Women" })).toBeVisible();
  await expect(page.getByText("3 items")).toBeVisible();

  await page.getByRole("link", { name: "Blossom", exact: true }).click();
  await expect(page).toHaveURL(/\/collections\/women\?print=blossom$/);
  await expect(page.getByRole("link", { name: "Blossom", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByRole("link", { name: /Pocket Tee/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Crewneck Sweatshirt/ })).toHaveCount(0);
  await expect(page.getByText("1 item", { exact: true })).toBeVisible();

  // An unknown print falls back to everything.
  await page.goto("/collections/women?print=nope");
  await expect(page.getByText("3 items")).toBeVisible();
});

test("Shop all supports ?print=, audience chips and an empty result", async ({ page }) => {
  await page.goto("/collections/all?print=alpine-deer");
  await expect(page.getByRole("link", { name: /Everyday Hoodie/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Pocket Tee/ })).toHaveCount(0);

  await page.getByRole("main").getByRole("link", { name: "Men", exact: true }).click();
  await expect(page).toHaveURL(/print=alpine-deer/);
  await expect(page).toHaveURL(/for=men/);
  await expect(page.getByRole("link", { name: /Crewneck Sweatshirt/ })).toHaveCount(0);

  // Every print comes in every cut, so empty it with a size: the bandanas are one size.
  await page.goto("/collections/all?for=dog&size=XL");
  await expect(page.getByText("Nothing matches those filters.")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/collections\/all$/);
});

test("sort reorders the grid", async ({ page }) => {
  await page.goto("/collections/women?sort=price-desc");
  const names = page.getByRole("main").getByRole("heading", { level: 2 });
  // Sorted by the price charged: the $91.80 sale set is above the $54 sweatshirt.
  await expect(names.first()).toHaveText("Pine & Ornament Women's Set");

  await page.goto("/collections/women?sort=price-asc");
  await expect(names.first()).toHaveText("Pocket Tee");

  // The menu is a plain disclosure of links.
  await page.getByText("Sort: Price: low to high").click();
  await page.getByRole("link", { name: "Price: high to low" }).click();
  await expect(page).toHaveURL(/sort=price-desc/);
  await expect(names.first()).toHaveText("Pine & Ornament Women's Set");

  // Unknown sort values fall back to Featured.
  await page.goto("/collections/women?sort=bogus");
  await expect(page.getByText("Sort: Featured")).toBeVisible();
});

test("the Size menu filters to products with that size", async ({ page }) => {
  await page.goto("/collections/all");
  await page.getByText("Size", { exact: true }).click();
  await page.getByRole("link", { name: "XL", exact: true }).click();
  await expect(page).toHaveURL(/size=XL/);
  await expect(page.getByText("Size: XL")).toBeVisible();
  // Every adult product comes in XL (8); the kids sets, baby rompers and bandanas don't.
  await expect(page.getByText("8 items")).toBeVisible();

  // A size no product has is ignored.
  await page.goto("/collections/all?size=XXXL");
  await expect(page.getByText("Size: XXXL")).toHaveCount(0);
  await expect(page.getByText("18 items")).toBeVisible();
});

test("an audience page has Fit & fabric and links to the other audiences", async ({ page }) => {
  await page.goto("/collections/women");
  await expect(page.getByRole("heading", { level: 2, name: "Fit & fabric" })).toBeVisible();
  await expect(page.getByText("Relaxed through the body. Sizes S–XL.")).toBeVisible();
  await expect(page.getByText(/runs a little big\. Between two sizes\? We recommend sizing down\./)).toBeVisible();
  await expect(page.getByRole("region", { name: "Fit & fabric" }).getByRole("img")).toHaveAttribute("src", /\/photos\/fitFabric-1-/);
  await expect(page.getByText("If the size isn't quite right, exchange it for store credit.")).toBeVisible();
  await expect(page.getByText("Care", { exact: true })).toBeVisible();
  await expect(page.getByText("Safety", { exact: true })).toHaveCount(0);
  // No placeholders on the page.
  await expect(page.getByText(/\[[A-Z ]+/)).toHaveCount(0);

  const family = page.getByRole("region", { name: "Complete the family set" });
  await expect(family.getByRole("link")).toHaveCount(4);
  // Each tile shows a product photo from that audience.
  await expect(family.locator("img")).toHaveCount(4);
  await expect(family.getByRole("link", { name: /Women/ })).toHaveCount(0);
  await expect(family.getByRole("link", { name: /Dog/ })).toBeVisible();
  await family.getByRole("link", { name: /Kids/ }).click();
  await expect(page).toHaveURL(/\/collections\/kids$/);
  await expect(page.getByText("Relaxed through the body. Sizes 2T–5T.")).toBeVisible();
  await expect(page.getByText("Viscose from bamboo").first()).toBeVisible();
  await expect(page.getByText(/Smooth, soft and breathable/)).toBeVisible();
  await expect(
    page.getByText("Flame resistant. Made to meet US children's sleepwear safety requirements."),
  ).toBeVisible();
  await expect(page.getByText(/Not flame resistant/)).toHaveCount(0);
});

test("the Baby page keeps its snug-fit wording and says the rompers are not flame resistant", async ({ page }) => {
  await page.goto("/collections/baby");
  await expect(page.getByText(/^Snug fit\./)).toBeVisible();
  await expect(page.getByText(/Not flame resistant\./)).toBeVisible();
});

test("a product card links to matching audiences in the same print", async ({ page }) => {
  await page.goto("/collections/women?print=blossom");
  // Blossom also comes in Kids.
  await page.getByRole("link", { name: "Shop Kids in Blossom" }).click();
  await expect(page).toHaveURL(/\/collections\/kids\?print=blossom$/);
  await expect(page.getByRole("link", { name: /Little Lounge Set/ })).toBeVisible();
});

test("Dog is a cut in the menu, and its page has the pajama fabric and care but no flame claim", async ({ page }) => {
  await page.goto("/collections/women");
  await page.getByRole("banner").getByRole("link", { name: "Dog", exact: true }).first().click();
  await expect(page).toHaveURL(/\/collections\/dog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dog" })).toBeVisible();
  await expect(page.getByText("A little something for the dog in your family.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Fit & fabric" })).toBeVisible();
  await expect(page.getByText("Triangle tie bandana.")).toBeVisible();
  await expect(page.getByText("Viscose from bamboo").first()).toBeVisible();
  await expect(page.getByText(/flame/i)).toHaveCount(0);
});

test("a print collection shows the plain listing without audience sections", async ({ page }) => {
  await page.goto("/collections/blossom");
  await expect(page.getByRole("heading", { level: 1, name: "Blossom" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fit & fabric" })).toHaveCount(0);
});

test("search finds products and explains an empty result", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Search" }).first().click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();

  await page.getByLabel("Search the shop").fill("hoodie");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/search\?q=hoodie$/);
  await expect(page.getByText(/1 result for/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Everyday Hoodie/ })).toBeVisible();

  await page.getByLabel("Search the shop").fill("zzzzqq");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText(/couldn.t find anything/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Shop all" })).toBeVisible();

  // Search results stay out of search engines.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
