import { expect, test } from "@playwright/test";

test("opens on the headline and has the three anchored sections", async ({ page }) => {
  await page.goto("/details");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Softer, the whole way through.");
  await expect(page).toHaveTitle("In the details | Mon Mon");
  for (const id of ["fabric", "collar", "romper"]) {
    await expect(page.locator(`section#${id}`)).toBeAttached();
  }
  await expect(page.getByRole("heading", { level: 2, name: "Viscose from bamboo" })).toBeVisible();
});

test("the fabric section compares viscose from bamboo with cotton and synthetics", async ({ page }) => {
  await page.goto("/details");
  const fabric = page.locator("section#fabric");
  await expect(fabric.getByRole("heading", { level: 3, name: "Next to cotton and synthetics" })).toBeVisible();
  const columns = fabric.locator("li", { has: page.locator("dl") });
  await expect(columns).toHaveCount(3);
  await expect(columns.nth(1)).toContainText("Cotton");
  await expect(columns.nth(2)).toContainText("Synthetics");
  await expect(columns.nth(0).locator("dt")).toHaveText(["Against the skin", "Breathability"]);
  // The fabric section makes no flame-resistance claim; only the kids' line further down does.
  await expect(fabric).not.toContainText(/flame/i);
  await expect(page.getByText("Kids' sets are flame resistant and have a relaxed fit.")).toBeVisible();
  await expect(page.getByText(/Not flame resistant/)).toHaveCount(0);
});

test("the closing button goes to the shop", async ({ page }) => {
  await page.goto("/details");
  await expect(page.getByRole("link", { name: "Shop Now", exact: true })).toHaveAttribute("href", "/collections/all");
});

test("each home card lands on its section, below the sticky bars", async ({ page }) => {
  for (const [name, id] of [
    [/scalloped collar/, "collar"],
    [/Viscose from bamboo, smooth/, "fabric"],
    [/Zip rompers/, "romper"],
  ] as const) {
    await page.goto("/");
    await page.locator('section[aria-labelledby="details-heading"]').getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`/details#${id}$`));
    const target = page.locator(`section#${id}`);
    await expect(target).toBeInViewport();
    await expect.poll(async () => (await target.boundingBox())!.y).toBeGreaterThanOrEqual(0);
    // The sticky bars don't cover the top of the section.
    const bars = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
    expect((await target.boundingBox())!.y).toBeGreaterThanOrEqual(bars - 2);
  }
});

test("linked from the footer and from Fabric & care", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "In the details" })).toHaveAttribute(
    "href",
    "/details",
  );
  await page.goto("/help/fabric-care");
  await expect(page.getByRole("link", { name: /next to cotton and synthetics/ })).toHaveAttribute(
    "href",
    "/details#fabric",
  );
});

test("is in the sitemap", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain("/details</loc>");
});

test("no sideways scrolling on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/details");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
