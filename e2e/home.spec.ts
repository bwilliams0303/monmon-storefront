import { expect, test, type Page } from "@playwright/test";

// The seed gives Blossom (Women, Kids), Alpine Deer (Women, Men, Dog) and Pine & Ornament (all five
// cuts) photos in more than one cut, so the carousels have something to flip through.

const blossom = (page: Page) => page.locator('section[aria-labelledby="print-blossom"]');
const activeChip = (band: ReturnType<typeof blossom>) => band.locator('ul a[aria-current="true"]');

test("hero: holiday headline, one Shop Now button, no subheading", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByRole("main").locator("section").first();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Christmas morning, all in one print.");
  const button = hero.getByRole("link", { name: "Shop Now", exact: true });
  await expect(button).toHaveAttribute("href", "/collections/all");
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(60);
  expect(box.width).toBeGreaterThanOrEqual(270);
  // The headline and the button are all the hero says.
  await expect(hero.locator("p")).toHaveCount(0);
  await expect(page.getByText("Made to match, baby to adult")).toHaveCount(0);
});

test("hero button fills the width on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const box = (await page.getByRole("link", { name: "Shop Now", exact: true }).boundingBox())!;
  expect(box.width).toBeGreaterThan(340);
  expect(box.height).toBeGreaterThanOrEqual(60);
});

test("three print panels with a From price, and the sale price crossed out on Pine & Ornament", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  for (const name of ["Blossom", "Alpine Deer", "Pine & Ornament"]) {
    await expect(main.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(blossom(page)).toContainText("From $32");
  const pine = page.locator('section[aria-labelledby="print-pine-and-ornament"]');
  await expect(pine.locator("s")).toContainText("$48");
  await expect(pine).toContainText("$40.80");
});

test("a chip links to the shop for that print and cut, and the first photo is in the page", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  await expect(band.getByRole("link", { name: "Kids" })).toHaveAttribute("href", "/collections/kids?print=blossom");
  await expect(band.getByRole("link", { name: "Shop Blossom for Women" })).toHaveAttribute(
    "href",
    "/collections/women?print=blossom",
  );
  await expect(activeChip(band)).toHaveText("Women");
});

test("next and previous flip through the photos and move the chip from cut to cut", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  const next = band.getByRole("button", { name: "Next photo" });
  await expect(activeChip(band)).toHaveText("Women");

  // Blossom has two Women photos, then the Kids photos.
  await next.click();
  await expect(activeChip(band)).toHaveText("Women");
  await next.click();
  await expect(activeChip(band)).toHaveText("Kids");
  await expect(band.getByRole("link", { name: "Shop Blossom for Kids" })).toHaveAttribute(
    "href",
    "/collections/kids?print=blossom",
  );
  await expect(band.getByRole("status")).toHaveText(/Photo 3 of \d, Kids/);

  await band.getByRole("button", { name: "Previous photo" }).click();
  await expect(activeChip(band)).toHaveText("Women");
});

test("hovering a chip jumps to that cut", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  await band.getByRole("link", { name: "Kids" }).hover();
  await expect(activeChip(band)).toHaveText("Kids");
  await band.getByRole("link", { name: "Women" }).hover();
  await expect(activeChip(band)).toHaveText("Women");
});

// The fake clock fires a timer at once, but React sets the next one only after it re-renders, so
// advance one photo at a time.
async function advance(page: Page, photos: number) {
  for (let i = 0; i < photos; i++) {
    await page.clock.runFor(4500 + 3000);
    await page.waitForTimeout(100);
  }
}
const leave = async (page: Page) => {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
};

test("it plays by itself, the pause button stops it and play starts it again", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  const band = blossom(page);
  await band.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const pause = band.getByRole("button", { name: "Pause photos" });
  await expect(pause).toBeVisible();
  const box = (await pause.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  // Blossom's photos are Women, Women, Kids, Kids.
  await expect(activeChip(band)).toHaveText("Women");
  await advance(page, 2);
  await expect(activeChip(band)).toHaveText("Kids");

  await pause.click();
  const play = band.getByRole("button", { name: "Play photos" });
  await expect(play).toBeVisible();
  await leave(page);
  await advance(page, 3);
  await expect(activeChip(band)).toHaveText("Kids");

  await play.click();
  await leave(page);
  await advance(page, 2);
  await expect(activeChip(band)).toHaveText("Women");
});

test("hovering the photo holds the autoplay", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  const band = blossom(page);
  await band.scrollIntoViewIfNeeded();
  await band.getByRole("link", { name: /^Shop Blossom for/ }).hover();
  await advance(page, 3);
  await expect(activeChip(band)).toHaveText("Women");
});

test("with reduced motion nothing plays by itself, there is no pause button, and next still works", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.goto("/");
  const band = blossom(page);
  await band.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await expect(band.getByRole("button", { name: "Next photo" })).toBeVisible();
  await page.clock.runFor(30_000);
  await expect(activeChip(band)).toHaveText("Women");
  await expect(band.getByRole("button", { name: /pause|play/i })).toHaveCount(0);

  await band.getByRole("button", { name: "Next photo" }).click();
  await band.getByRole("button", { name: "Next photo" }).click();
  await expect(activeChip(band)).toHaveText("Kids");
});

test("only the photo on show and its neighbours are in the page", async ({ page }) => {
  await page.goto("/");
  // Pine & Ornament has five photos; at most the current and the next are there before any change.
  const pine = page.locator('section[aria-labelledby="print-pine-and-ornament"]');
  await expect(pine.locator("img")).toHaveCount(2);
});

test("In the details: three cards, each linking to its part of /details", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: "In the details" })).toBeVisible();
  const section = main.locator('section[aria-labelledby="details-heading"]');
  await expect(section.getByRole("link")).toHaveCount(3);
  await expect(section.getByRole("link", { name: /scalloped collar/ })).toHaveAttribute("href", "/details#collar");
  await expect(section.getByRole("link", { name: /Viscose from bamboo, smooth with a fluid drape\./ })).toHaveAttribute(
    "href",
    "/details#fabric",
  );
  await expect(section.getByRole("link", { name: /Zip rompers/ })).toHaveAttribute("href", "/details#romper");
});

test("closing section", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: "Good morning, everyone." })).toBeVisible();
  await expect(main.getByRole("link", { name: "Our story" })).toHaveAttribute("href", "/about");
});

test("home page has no horizontal scroll on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
