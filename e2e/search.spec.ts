import { expect, test } from "@playwright/test";

// A long unbroken search word is echoed back in the results line; it must wrap, not widen the page.
test("a long unbroken search word does not make the page scroll sideways on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/search?q=${"x".repeat(70)}`);
  await expect(page.getByText(/couldn.t find anything for/)).toBeVisible();
  const { scroll, inner } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(inner);
});
