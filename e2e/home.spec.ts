import { expect, test, type Page } from "@playwright/test";

// The seed gives every print all five cuts. Blossom's photos are Women, Women, Men, Kids, Kids, Baby,
// Dog; only Pine & Ornament is on sale.

const blossom = (page: Page) => page.locator('section[aria-labelledby="print-blossom"]');
const activeChip = (band: ReturnType<typeof blossom>) => band.locator('ul a[aria-current="true"]');

test("hero: headline, one short line and a Shop now pill in the bottom-left panel", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const hero = page.getByRole("main").locator("section").first();

  // Until 31 Dec the Christmas headline; from 1 Jan "Soft nights and slow mornings." (unit-tested).
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Christmas morning, all in one print\.|Soft nights and slow mornings\.)$/);
  await expect(hero.getByText("Made to match, baby to adult.")).toBeVisible();
  const button = hero.getByRole("link", { name: "Shop now", exact: true });
  await expect(button).toHaveAttribute("href", "/collections/all");
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(48);

  // The panel sits 32px from the bottom-left corner and is at most 420px wide.
  const heroBox = (await hero.boundingBox())!;
  const panel = (await page.getByRole("heading", { level: 1 }).locator("xpath=..").boundingBox())!;
  expect(panel.x - heroBox.x).toBeCloseTo(32, 0);
  expect(heroBox.y + heroBox.height - (panel.y + panel.height)).toBeCloseTo(32, 0);
  expect(panel.width).toBeLessThanOrEqual(420);
});

test("hero panel spans the phone width minus 16px gutters", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const panel = (await page.getByRole("heading", { level: 1 }).locator("xpath=..").boundingBox())!;
  expect(panel.x).toBeCloseTo(16, 0);
  expect(panel.width).toBeCloseTo(390 - 32, 0);
  const button = (await page.getByRole("link", { name: "Shop now", exact: true }).boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(48);
});

const pineBand = (page: Page) => page.locator('section[aria-labelledby="print-pine-and-ornament"]');
const priceLine = (band: ReturnType<typeof blossom>) => band.locator("p.text-lead");

test("three print panels in the owner's order: Pine & Ornament, Alpine Deer, Blossom", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const names = await main.locator('section[aria-labelledby^="print-"] h2').allInnerTexts();
  expect(names).toEqual(["Pine & Ornament", "Alpine Deer", "Blossom"]);
  await expect(blossom(page)).toContainText("From $32");
  // The first photo is a Women photo, so the price is the Women price: the sale, the original crossed out.
  const pine = pineBand(page);
  await expect(pine.locator("s")).toContainText("$108");
  await expect(pine).toContainText("$91.80");
});

test("the price follows the photo: Women, then Men, Kids, Baby and Dog each show their own", async ({ page }) => {
  await page.goto("/");
  const band = pineBand(page);
  await band.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const next = band.getByRole("button", { name: "Next photo" });
  const price = priceLine(band);
  const strike = price.locator("s");

  await expect(activeChip(band)).toHaveText("Women");
  await expect(price).toContainText("From");
  await expect(price.locator("span.text-christmas-red")).toContainText("$91.80");
  await expect(strike).toContainText("$108");

  // Step to each next cut: the price is that cut's. (Women and Men share a price in the seed.)
  const expected: Record<string, [string, string]> = {
    Men: ["$91.80", "$108"],
    Kids: ["$54.40", "$64"],
    Baby: ["$40.80", "$48"],
    Dog: ["$15.30", "$18"],
  };
  let seen = "Women";
  for (let i = 0; i < 12 && seen !== "Dog"; i++) {
    await next.click();
    seen = await activeChip(band).innerText();
    const want = expected[seen];
    if (!want) continue;
    await expect(price.locator("span.text-christmas-red")).toContainText(want[0]);
    await expect(strike).toContainText(want[1]);
  }
  expect(seen).toBe("Dog");
  // Announced on a button press, with the cut and its price.
  await expect(band.getByRole("status")).toHaveText(/Dog, From \$15\.30, was \$18/);

  // Hovering a chip changes the price too, and no announcement is made for that.
  await band.getByRole("link", { name: "Kids" }).hover();
  await expect(price.locator("span.text-christmas-red")).toContainText("$54.40");
  await expect(strike).toContainText("$64");
});

test("a cut with no sale shows a plain price, and the price line keeps its height", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  await band.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const box = band.locator("p.text-lead").locator("xpath=..");
  const before = (await box.boundingBox())!.height;
  await expect(priceLine(band)).toContainText("From $32");
  await expect(priceLine(band).locator("s")).toHaveCount(0);
  await band.getByRole("button", { name: "Next photo" }).click();
  await band.getByRole("button", { name: "Next photo" }).click();
  await expect(activeChip(band)).toHaveText("Men");
  await expect(priceLine(band)).toContainText("From $108");
  await expect(priceLine(band).locator("s")).toHaveCount(0);
  expect((await box.boundingBox())!.height).toBe(before);
});

test("autoplay moves the price along with the photo without announcing it", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  const band = blossom(page);
  await band.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await expect(priceLine(band)).toContainText("From $32");
  await advance(page, 3);
  await expect(activeChip(band)).toHaveText("Kids");
  await expect(priceLine(band)).toContainText("From $38");
  await expect(band.getByRole("status")).toHaveText("");
});

test("a chip links to the shop for that print and cut, and the Shop link goes to the print", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  await expect(band.getByRole("link", { name: "Kids" })).toHaveAttribute("href", "/collections/kids?print=blossom");
  await expect(band.getByRole("link", { name: "Shop Blossom", exact: true })).toHaveAttribute(
    "href",
    "/collections/all?print=blossom",
  );
  await expect(activeChip(band)).toHaveText("Women");
});

test("next and previous flip through the photos and move the chip from cut to cut", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  const next = band.getByRole("button", { name: "Next photo" });
  await expect(activeChip(band)).toHaveText("Women");

  // Blossom has two Women photos, then one Men photo, then the Kids photos.
  await next.click();
  await expect(activeChip(band)).toHaveText("Women");
  await next.click();
  await expect(activeChip(band)).toHaveText("Men");
  await next.click();
  await expect(activeChip(band)).toHaveText("Kids");
  await expect(band.getByRole("status")).toHaveText(/Photo 4 of \d, Kids/);

  await band.getByRole("button", { name: "Previous photo" }).click();
  await expect(activeChip(band)).toHaveText("Men");
});

test("hovering a chip jumps to that cut", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  await band.getByRole("link", { name: "Kids" }).hover();
  await expect(activeChip(band)).toHaveText("Kids");
  await band.getByRole("link", { name: "Women" }).hover();
  await expect(activeChip(band)).toHaveText("Women");
});

test("focusing a chip announces which cut is now shown, and hovering stays silent", async ({ page }) => {
  await page.goto("/");
  const band = blossom(page);
  const status = band.getByRole("status");
  await expect(status).toHaveText("");

  await band.getByRole("link", { name: "Kids" }).hover();
  await expect(activeChip(band)).toHaveText("Kids");
  await expect(status).toHaveText("");

  await page.mouse.move(0, 0);
  await band.getByRole("link", { name: "Men", exact: true }).focus();
  await expect(activeChip(band)).toHaveText("Men");
  await expect(status).toHaveText(/^Showing Men/);
  await band.getByRole("link", { name: "Women" }).focus();
  await expect(status).toHaveText(/^Showing Women/);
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

  // Blossom's photos are Women, Women, Men, Kids, Kids, Baby, Dog.
  await expect(activeChip(band)).toHaveText("Women");
  await advance(page, 2);
  await expect(activeChip(band)).toHaveText("Men");

  await pause.click();
  const play = band.getByRole("button", { name: "Play photos" });
  await expect(play).toBeVisible();
  await leave(page);
  await advance(page, 3);
  await expect(activeChip(band)).toHaveText("Men");

  await play.click();
  await leave(page);
  await advance(page, 3);
  await expect(activeChip(band)).toHaveText("Baby");
});

test("hovering the photo holds the autoplay", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  const band = blossom(page);
  await band.scrollIntoViewIfNeeded();
  await band.locator(".photo-stack").hover();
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
  await expect(activeChip(band)).toHaveText("Men");
});

test("a stack draws at most five prints and only the one on top is read out", async ({ page }) => {
  await page.goto("/");
  const pine = page.locator('section[aria-labelledby="print-pine-and-ornament"]');
  await expect(pine.locator(".photo-stack figure")).toHaveCount(5);
  await expect(pine.locator(".photo-stack figure:not([aria-hidden])")).toHaveCount(1);
  // Blossom has seven photos but still only five prints.
  await expect(blossom(page).locator(".photo-stack figure")).toHaveCount(5);
});

test("each print caption names the cut and the print", async ({ page }) => {
  await page.goto("/");
  const top = blossom(page).locator(".photo-stack figure:not([aria-hidden]) figcaption");
  await expect(top).toContainText("Women set");
  await expect(top).toContainText("Blossom");
});

test("every homepage photo card links to what it shows", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const topLink = (section: string) =>
    main.locator(`section[aria-labelledby="${section}"] .photo-stack figure:not([aria-hidden]) a`);
  // Print photos open the product in the photo; the fabric stack opens /details; the story opens /about.
  await expect(topLink("print-blossom")).toHaveAttribute("href", /^\/products\/[a-z0-9-]+$/);
  await expect(topLink("details-heading")).toHaveAttribute("href", "/details#fabric");
  await expect(topLink("story-heading")).toHaveAttribute("href", "/about");
  // Only the print on top is a working link, so each stack is one tab stop for its photo. The prints
  // behind keep their link switched off (rebuilding it on every move flashed an empty frame).
  for (const section of ["print-blossom", "details-heading", "story-heading"]) {
    const stack = main.locator(`section[aria-labelledby="${section}"] .photo-stack`);
    await expect(topLink(section)).toHaveCount(1);
    await expect(stack.locator('a:not([tabindex="-1"])')).toHaveCount(1);
    await expect(stack.getByRole("link")).toHaveCount(1);
  }
});

test("a stack move keeps every photo element, so no print flashes empty while its photo redraws", async ({ page }) => {
  await page.goto("/");
  const stage = page.getByRole("main").locator('section[aria-labelledby="story-heading"] .photo-stack');
  await stage.scrollIntoViewIfNeeded();
  // Mark the photo elements, move the stack twice, then check the same elements are still there.
  await stage.locator("img").evaluateAll((imgs) => imgs.forEach((img) => img.setAttribute("data-kept", "")));
  const topSrc = await stage.locator("figure:not([aria-hidden]) img").getAttribute("src");
  await stage.press("ArrowRight");
  await expect(stage.locator("figure:not([aria-hidden]) img")).not.toHaveAttribute("src", topSrc!);
  await stage.press("ArrowRight");
  await page.waitForTimeout(1500);
  await expect(stage.locator("img:not([data-kept])")).toHaveCount(0);
  await expect(stage.locator("img[data-kept]")).toHaveCount(3);
});

test("Softer, the whole way through: the comparison table, the fabric photo print and a link to /details", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const section = main.locator('section[aria-labelledby="details-heading"]');
  await expect(section.getByRole("heading", { level: 2, name: "Softer, the whole way through." })).toBeVisible();
  const table = section.getByRole("table", { name: "Next to cotton and synthetics" });
  await expect(table.getByRole("columnheader")).toHaveText(["Viscose from bamboo", "Cotton", "Synthetics"]);
  await expect(table.getByRole("rowheader")).toHaveText(["Against the skin", "Breathability"]);
  await expect(table).toContainText("Smooth and soft, with a fluid drape.");
  await expect(section.locator(".photo-stack figure.photo-print").first()).toBeVisible();
  await expect(section.getByRole("link", { name: "In the details", exact: true })).toHaveAttribute("href", "/details");
});

test("the story section has a photo-print stack, the owner's words and a Learn more link", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByText("Good morning", { exact: false })).toHaveCount(0);
  const story = main.locator('section[aria-labelledby="story-heading"]');
  await expect(story.getByText("Our story", { exact: true })).toBeVisible();
  await expect(story.getByRole("heading", { level: 2, name: "It started with our daughter." })).toBeVisible();
  await expect(story).toContainText(
    "She's the little lemon in our logo. When I looked for matching pajamas for our family, nothing felt like us. So I made them.",
  );
  // It comes after "In the details", and the picture is small, not full width.
  const detailsBox = (await main.locator('section[aria-labelledby="details-heading"]').boundingBox())!;
  const storyBox = (await story.boundingBox())!;
  expect(storyBox.y).toBeGreaterThan(detailsBox.y);
  // The picture is a stack of three photo prints, not full width.
  await expect(story.locator(".photo-stack figure")).toHaveCount(3);
  const photo = (await story.locator(".photo-stack").boundingBox())!;
  expect(photo.width).toBeGreaterThanOrEqual(280);
  expect(photo.width).toBeLessThanOrEqual(420);

  const link = story.getByRole("link", { name: "Learn more", exact: true });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page).toHaveURL(/\/about$/);
});

test("the story stack sits above the words on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const story = page.getByRole("main").locator('section[aria-labelledby="story-heading"]');
  const photo = (await story.locator(".photo-stack").boundingBox())!;
  const heading = (await story.getByRole("heading").boundingBox())!;
  expect(photo.y + photo.height).toBeLessThanOrEqual(heading.y);
});

test("the hero is a fixed-height box, so the first print band peeks above the fold", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const hero = (await page.getByRole("main").locator("section").first().boundingBox())!;
  // clamp(520px, 74vh, 760px) at 900px tall is 666px.
  expect(hero.height).toBeGreaterThanOrEqual(520);
  expect(hero.height).toBeLessThanOrEqual(760);
  expect(hero.y + hero.height).toBeLessThan(900 - 60);
});

test("the phone hero is about 78% of the screen, with the button above the fold", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const hero = (await page.getByRole("main").locator("section").first().boundingBox())!;
  expect(hero.height).toBeGreaterThanOrEqual(520);
  expect(hero.height).toBeLessThanOrEqual(844 * 0.78 + 1);
  const button = (await page.getByRole("link", { name: "Shop now", exact: true }).boundingBox())!;
  expect(button.y + button.height).toBeLessThan(844);
});

test("home page has no horizontal scroll on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
