import { expect, test, type Page } from "@playwright/test";

// Motion rules (docs/brand/USAGE.md, "Focus and motion"): every change of a home print carousel photo is
// the same soft crossfade, the new photo fading in over the old one, with no hard cut and no dip to the
// empty photo colour; with reduced motion nothing fades and nothing zooms.

const BAND = 'section[aria-labelledby="print-blossom"]';
const STAGE = `${BAND} div.touch-pan-y`;

type Frame = { t: number; f: Record<string, number> };

/** Records every photo's opacity on each animation frame while `act` runs, keyed by element (two slides can share a file). */
async function record(page: Page, act: () => Promise<void>, ms = 900): Promise<Frame[]> {
  await page.evaluate(
    ({ STAGE, ms }) => {
      const stage = document.querySelector(STAGE)!;
      const w = window as unknown as { __frames: Frame[]; __ids?: WeakMap<Element, string> };
      const frames: Frame[] = (w.__frames = []);
      // The same ids across recordings on one page, so a photo can be followed from one to the next.
      const ids = (w.__ids ??= new WeakMap());
      const id = (img: Element) => {
        if (!ids.has(img)) ids.set(img, `photo-${Math.random().toString(36).slice(2)}`);
        return ids.get(img)!;
      };
      const t0 = performance.now();
      const tick = () => {
        const f: Record<string, number> = {};
        for (const img of stage.querySelectorAll("img")) f[id(img)] = Number(getComputedStyle(img).opacity);
        frames.push({ t: performance.now() - t0, f });
        if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { STAGE, ms },
  );
  await act();
  await page.waitForTimeout(ms + 200);
  return page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);
}

/** The photo fully shown at the end. */
const shownAtEnd = (frames: Frame[]) => {
  const last = frames[frames.length - 1].f;
  const keys = Object.keys(last).filter((k) => last[k] > 0.99);
  expect(keys).toHaveLength(1);
  return keys[0];
};
/** The most opaque photo in each frame: below 1 means the empty photo colour shows through. */
const leastCover = (frames: Frame[]) => Math.min(...frames.map((x) => Math.max(0, ...Object.values(x.f))));
const fadedIn = (frames: Frame[], key: string) => frames.some((x) => (x.f[key] ?? 0) > 0.05 && (x.f[key] ?? 0) < 0.95);

async function openBand(page: Page) {
  await page.goto("/");
  await page.locator(BAND).scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
}

for (const [name, act] of [
  ["Previous", (page: Page) => page.locator(BAND).getByRole("button", { name: "Previous photo" }).click()],
  ["Next", (page: Page) => page.locator(BAND).getByRole("button", { name: "Next photo" }).click()],
  ["hovering a chip", (page: Page) => page.locator(BAND).getByRole("link", { name: "Baby", exact: true }).hover()],
] as const) {
  test(`${name} fades the new photo in over the old one, with no hard cut and no dip`, async ({ page }) => {
    await openBand(page);
    const before = shownAtEnd(await record(page, async () => {}, 50));
    const frames = await record(page, () => act(page));
    const after = shownAtEnd(frames);
    expect(after).not.toBe(before);
    expect(fadedIn(frames, after)).toBe(true);
    expect(leastCover(frames)).toBeGreaterThan(0.99);
  });
}

test("quick clicks and a reversal mid-fade never dip to the empty photo colour, and end on one photo", async ({ page }) => {
  await openBand(page);
  const band = page.locator(BAND);
  const next = band.getByRole("button", { name: "Next photo" });
  const frames = await record(
    page,
    async () => {
      await next.click();
      await page.waitForTimeout(120);
      await next.click();
      await page.waitForTimeout(120);
      await band.getByRole("button", { name: "Previous photo" }).click();
    },
    1400,
  );
  expect(leastCover(frames)).toBeGreaterThan(0.99);
  shownAtEnd(frames);
  // Women, Women, Men...: two steps forward and one back is the second Women photo.
  await expect(band.locator('ul a[aria-current="true"]')).toHaveText("Women");
  await expect(band.getByRole("status")).toHaveText(/Photo 2 of \d/);
});

test("the keyboard drives the same crossfade", async ({ page }) => {
  await openBand(page);
  const previous = page.locator(BAND).getByRole("button", { name: "Previous photo" });
  await previous.focus();
  const frames = await record(page, () => page.keyboard.press("Enter"));
  expect(fadedIn(frames, shownAtEnd(frames))).toBe(true);
  expect(leastCover(frames)).toBeGreaterThan(0.99);
  await expect(previous).toBeFocused();
});

test("with reduced motion, Previous swaps the photo at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBand(page);
  const frames = await record(page, () => page.locator(BAND).getByRole("button", { name: "Previous photo" }).click());
  const after = shownAtEnd(frames);
  expect(fadedIn(frames, after)).toBe(false);
  expect(leastCover(frames)).toBeGreaterThan(0.99);
});

test("the product card photo zooms a little on hover, and not at all with reduced motion", async ({ page }) => {
  const card = page.locator("main ul li a.group img").first();
  await page.goto("/collections/all");
  await card.hover();
  await expect.poll(() => card.evaluate((img) => getComputedStyle(img).scale)).toBe("1.02");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(0, 0);
  await page.reload();
  await card.hover();
  await page.waitForTimeout(400);
  expect(await card.evaluate((img) => getComputedStyle(img).scale)).toBe("none");
});
