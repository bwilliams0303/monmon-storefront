import { expect, test, type Locator, type Page } from "@playwright/test";

// Motion rules (docs/brand/USAGE.md, "Focus and motion"): a home print stack shuffles its photo prints
// (next: the front print slides out to the right and tucks in at the back; previous: the back print is
// pulled out to the left and lands on top), moving transform only; with reduced motion nothing moves
// and the prints reorder at once.

const BAND = 'section[aria-labelledby="print-blossom"]';
const STAGE = `${BAND} .photo-stack`;

/** The photo on top: the one print not hidden from screen readers. */
const topSrc = (page: Page) => page.locator(`${STAGE} figure:not([aria-hidden]) img`).getAttribute("src");
const top = (page: Page) => page.locator(`${STAGE} figure:not([aria-hidden])`);

/** Samples the left edge of a print on every animation frame for `ms`, so a slide to the side shows up. */
async function trackLeft(page: Page, which: "front" | "back", act: () => Promise<void>, ms = 700) {
  const handle = await page.locator(STAGE).evaluateHandle(
    (stage, { which }) => {
      const figs = Array.from(stage.querySelectorAll("figure"));
      const pick = (f: HTMLElement) => f.style.zIndex;
      const sorted = [...figs].sort((a, b) => Number(pick(b as HTMLElement)) - Number(pick(a as HTMLElement)));
      const el = which === "front" ? sorted[0] : sorted[sorted.length - 1];
      const out = { start: el.getBoundingClientRect().left, min: Infinity, max: -Infinity, animated: false };
      const t0 = performance.now();
      const tick = () => {
        const left = el.getBoundingClientRect().left;
        out.min = Math.min(out.min, left);
        out.max = Math.max(out.max, left);
        if (el.getAnimations().length > 0) out.animated = true;
        if (performance.now() - t0 < 1400) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return out;
    },
    { which },
  );
  await act();
  await page.waitForTimeout(ms + 800);
  return handle.jsonValue();
}

async function openBand(page: Page) {
  await page.goto("/");
  await page.locator(BAND).scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
}

test("Next: the front print slides out to the right, tucks in at the back, and the next photo is on top", async ({ page }) => {
  await openBand(page);
  const before = await topSrc(page);
  const r = await trackLeft(page, "front", () => page.locator(BAND).getByRole("button", { name: "Next photo" }).click());
  expect(r.animated).toBe(true);
  // 78% of a 400px print, give or take the frame sampled.
  expect(r.max - r.start).toBeGreaterThan(150);
  await expect.poll(() => topSrc(page)).not.toBe(before);
  await expect(page.locator(`${STAGE} figure`)).toHaveCount(5);
});

test("Previous: the back print is pulled out to the left and lands on top", async ({ page }) => {
  await openBand(page);
  const before = await topSrc(page);
  const r = await trackLeft(page, "back", () => page.locator(BAND).getByRole("button", { name: "Previous photo" }).click());
  expect(r.animated).toBe(true);
  expect(r.start - r.min).toBeGreaterThan(150);
  await expect.poll(() => topSrc(page)).not.toBe(before);
  // Going back then forward again returns to the first photo.
  await page.locator(BAND).getByRole("button", { name: "Next photo" }).click();
  await expect.poll(() => topSrc(page)).toBe(before);
});

test("only transform moves: the prints never fade or change size", async ({ page }) => {
  await openBand(page);
  const fig = top(page);
  await page.locator(BAND).getByRole("button", { name: "Next photo" }).click();
  await page.waitForTimeout(150);
  const seen = await page.locator(`${STAGE} figure`).evaluateAll((els) =>
    els.map((el) => ({ opacity: getComputedStyle(el).opacity, w: Math.round(el.clientWidth) })),
  );
  expect(new Set(seen.map((s) => s.opacity))).toEqual(new Set(["1"]));
  expect(new Set(seen.map((s) => s.w)).size).toBe(1);
  await expect(fig).toHaveCount(1);
});

test("the keyboard drives the stack: right arrow is next, left arrow is previous, focus stays put", async ({ page }) => {
  await openBand(page);
  const stage = page.locator(STAGE);
  await stage.focus();
  const first = await topSrc(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => topSrc(page)).not.toBe(first);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => topSrc(page)).toBe(first);
  await expect(stage).toBeFocused();
  await expect(page.locator(BAND).getByRole("status")).toHaveText(/Photo 1 of \d/);
});

test("clicking the top print opens the product in the photo", async ({ page }) => {
  await openBand(page);
  // Hovering holds the autoplay, so the print on top cannot change between reading and clicking.
  await page.locator(STAGE).hover();
  const link = page.locator(`${STAGE} figure:not([aria-hidden]) a`);
  const href = (await link.getAttribute("href"))!;
  expect(href).toMatch(/^\/products\//);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test("clicking a stack whose prints have no link is next (the /details stacks)", async ({ page }) => {
  await page.goto("/details");
  const stage = page.locator("section#collar .photo-stack");
  await stage.scrollIntoViewIfNeeded();
  const src = () => stage.locator("figure:not([aria-hidden]) img").getAttribute("src");
  const first = await src();
  await stage.click({ position: { x: 100, y: 100 } });
  await expect.poll(src).not.toBe(first);
});

test("a swipe left is next and a swipe right is previous", async ({ page }) => {
  await openBand(page);
  const stage = page.locator(STAGE);
  const swipe = async (from: number, to: number) => {
    const box = (await stage.boundingBox())!;
    const y = box.y + box.height / 2;
    const init = (x: number) => ({ pointerType: "touch", pointerId: 7, isPrimary: true, clientX: x, clientY: y, bubbles: true });
    await stage.dispatchEvent("pointerdown", init(box.x + from));
    await stage.dispatchEvent("pointerup", init(box.x + to));
  };
  const first = await topSrc(page);
  await swipe(300, 100);
  await expect.poll(() => topSrc(page)).not.toBe(first);
  await swipe(100, 300);
  await expect.poll(() => topSrc(page)).toBe(first);
});

test("the pause button is 44px, swaps to Play, and the stack stays put while paused", async ({ page }) => {
  await page.clock.install();
  await openBand(page);
  const band = page.locator(BAND);
  const pause = band.getByRole("button", { name: "Pause photos" });
  const box = (await pause.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await pause.click();
  await expect(band.getByRole("button", { name: "Play photos" })).toBeVisible();
  await page.mouse.move(0, 0);
  const first = await topSrc(page);
  for (let i = 0; i < 3; i++) {
    await page.clock.runFor(7500);
    await page.waitForTimeout(100);
  }
  expect(await topSrc(page)).toBe(first);
});

test("with reduced motion nothing animates and previous reorders at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBand(page);
  const band = page.locator(BAND);
  await expect(band.getByRole("button", { name: /pause|play/i })).toHaveCount(0);
  const before = await topSrc(page);
  const r = await trackLeft(page, "back", () => band.getByRole("button", { name: "Previous photo" }).click());
  expect(r.animated).toBe(false);
  expect(Math.abs(r.max - r.start)).toBeLessThan(40);
  expect(Math.abs(r.min - r.start)).toBeLessThan(40);
  await expect.poll(() => topSrc(page)).not.toBe(before);
  // The prints do not tween to their new poses either.
  const transition = await page.locator(`${STAGE} figure`).first().evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(parseFloat(transition)).toBeLessThan(0.001);
});

test("the product card photo zooms a little on hover, and not at all with reduced motion", async ({ page }) => {
  const card: Locator = page.locator("main ul li a.group img").first();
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
