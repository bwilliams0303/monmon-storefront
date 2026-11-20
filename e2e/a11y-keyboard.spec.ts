import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { deleteTestOrder, insertTestOrder, variantBySku } from "./db";
import { devAuthIsAdmin } from "./env";
import { stubHeroVideo } from "./hero-video-stub";

// Keyboard-only and layout checks that axe can't make: skip link, mobile menu, menus, focus
// indicators, 320px reflow, unique page titles, reduced motion.

const activeLabel = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el ? (el.getAttribute("aria-label") ?? el.textContent ?? "").trim() : "";
  });

/** Press Tab until `matches` is true for the focused element (at most `max` presses). */
async function tabUntil(page: Page, matches: (label: string) => boolean, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (matches(await activeLabel(page))) return;
  }
  throw new Error(`Never reached the element after ${max} Tab presses`);
}

test("skip link is the first stop, shows on focus and moves focus to the main content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  const box = await skip.boundingBox();
  expect(box && box.width > 40 && box.height > 20).toBeTruthy();

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator("main")).toBeFocused();
  // The next Tab lands inside the page content, not back in the header.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("main"))).toBe(true);
});

test("mobile menu works with the keyboard alone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Open menu" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await tabUntil(page, (label) => label === "Open menu");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");

  const closeToggle = page.getByRole("button", { name: "Close menu" });
  await expect(closeToggle).toHaveAttribute("aria-expanded", "true");
  const menu = page.getByRole("navigation", { name: "Menu" });
  await expect(menu).toBeVisible();
  // Focus moved into the menu.
  expect(await page.evaluate(() => !!document.activeElement?.closest("#mobile-menu"))).toBe(true);

  // Tab around the menu more times than it has controls: focus never reaches the page behind it.
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    const place = await page.evaluate(() => {
      const el = document.activeElement;
      return el?.closest("#mobile-menu") ? "menu" : el === document.querySelector("header button") ? "toggle" : "other";
    });
    expect(place, `Tab ${i + 1}`).not.toBe("other");
  }
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => !!document.querySelector("main")?.closest("[inert]"))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // (The banner's messages that are not showing are inert on purpose; they carry data-active.)
  expect(await page.evaluate(() => document.querySelectorAll("[inert]:not([data-active])").length)).toBe(0);
});

test("product page accordions and option pickers can be used with the keyboard", async ({ page }) => {
  await page.goto("/products/classic-tee");
  const shipping = page.getByRole("button", { name: "Shipping & returns" });
  await expect(shipping).toHaveAttribute("aria-expanded", "false");
  await shipping.focus();
  await page.keyboard.press("Enter");
  await expect(shipping).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`#${await shipping.getAttribute("aria-controls")}`)).toBeVisible();
  await page.keyboard.press("Space");
  await expect(shipping).toHaveAttribute("aria-expanded", "false");

  // Size and colour are radio groups: arrow keys move through them and announce the choice.
  const colors = page.getByRole("group", { name: /^Color/ }).getByRole("radio");
  await colors.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(colors.nth(1)).toBeChecked();
  await expect(page.getByRole("group", { name: /^Color:/ })).toBeVisible();
});

test("the Sort menu opens with Enter and closes with Escape, returning focus", async ({ page }) => {
  await page.goto("/collections/all");
  const sort = page.getByRole("button", { name: /^Sort/ });
  await sort.focus();
  await expect(sort).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(sort).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("A");
  await page.keyboard.press("Escape");
  await expect(sort).toHaveAttribute("aria-expanded", "false");
  await expect(sort).toBeFocused();
});

test.describe("admin Actions menu", { tag: "@dev-auth" }, () => {
  let orderId = 0;
  test.beforeAll(async () => {
    orderId = (
      await insertTestOrder({
        sessionId: `cs_e2e_${randomUUID()}`,
        items: [{ name: "Keyboard Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
      })
    ).id;
  });
  test.afterAll(async () => {
    if (orderId) await deleteTestOrder(orderId);
  });

  test("opens, moves, closes and hands focus back using only the keyboard", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true under `next dev`.");
    await page.goto(`/admin/orders?filter=all&q=MM-${orderId}`);
    const row = page.getByRole("checkbox", { name: `Select MM-${orderId}` });
    await row.focus();
    await page.keyboard.press("Space");
    await expect(row).toBeChecked();

    const actions = page.getByRole("button", { name: /^Actions/ });
    await actions.focus();
    await page.keyboard.press("Enter");
    await expect(actions).toHaveAttribute("aria-expanded", "true");
    // Disabled items ("none bought yet") are skipped by the arrow keys.
    const items = page.locator('[role="menuitem"]:not([aria-disabled="true"])');
    await expect(items.first()).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(items.first()).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(actions).toBeFocused();

    // A dialog from the menu traps focus, closes with Escape and returns focus to Actions.
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Set package..." }).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(actions).toBeFocused();
  });
});

// A focus indicator you can see: an outline (2px or more) on every stop of a Tab walk.
for (const [name, path] of [
  ["home", "/"],
  ["product", "/products/classic-tee"],
  ["search", "/search"],
] as const) {
  test(`every Tab stop on ${name} has a visible focus outline`, async ({ page }) => {
    await page.goto(path);
    const seen = new Set<string>();
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        // Skip the Next.js dev-tools overlay, which only exists under `next dev`.
        if (!el || el === document.body || el.tagName.startsWith("NEXTJS")) return null;
        // Radio and checkbox inputs hidden behind a styled label draw the ring on that label or on
        // a wrapper around the group (has-[:focus-visible]); take the first that shows one.
        const candidates = el.matches("input.sr-only")
          ? [el.nextElementSibling, el.parentElement, el.parentElement?.parentElement]
          : [el];
        const styles = candidates.filter((c): c is Element => !!c).map((c) => getComputedStyle(c));
        const ring = styles.find((st) => st.outlineStyle !== "none" && parseFloat(st.outlineWidth) >= 2) ?? styles[0];
        return {
          id: `${el.tagName}[${el.getAttribute("type") ?? ""} ${el.id}]:${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 30)}`,
          style: ring.outlineStyle,
          width: parseFloat(ring.outlineWidth),
          shadow: ring.boxShadow,
        };
      });
      if (!info) continue;
      seen.add(info.id);
      const visible = (info.style !== "none" && info.width >= 2) || info.shadow !== "none";
      expect(visible, `focus ring missing on ${info.id}`).toBe(true);
    }
    expect(seen.size).toBeGreaterThan(5);
  });
}

// Zoom to 400% on a desktop screen is a 320px-wide layout: nothing may scroll sideways.
for (const path of ["/", "/collections/all", "/products/classic-tee", "/cart", "/search?q=tee", "/policies/privacy", "/about", "/details"]) {
  test(`no sideways scrolling at 320px wide: ${path}`, async ({ page }) => {
    await stubHeroVideo(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("no sideways scrolling at 320px wide: /cart with items in it", async ({ page, context }) => {
  const lines = await Promise.all(
    ["NC-NAV-M", "ADDB-ALP-One size"].map(async (sku) => ({ variantId: (await variantBySku(sku)).id, quantity: 1 })),
  );
  await context.addCookies([
    { name: "cart", value: encodeURIComponent(JSON.stringify(lines)), url: "http://localhost:" + (process.env.E2E_PORT ?? "3000") },
  ]);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/cart");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: /^Update/ }).first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("every page has its own title", async ({ page }) => {
  const paths = [
    "/",
    "/collections/all",
    "/collections/women",
    "/products/classic-tee",
    "/cart",
    "/search",
    "/about",
    "/details",
    "/policies/privacy",
    "/policies/returns",
    "/policies/shipping",
    "/policies/terms",
    "/auth/forgot",
    "/this-page-does-not-exist",
  ];
  const titles = new Map<string, string>();
  for (const path of paths) {
    await page.goto(path);
    const title = (await page.title()).trim();
    expect(title, `title of ${path}`).not.toBe("");
    expect(titles.get(title), `${path} repeats the title of ${titles.get(title)}`).toBeUndefined();
    titles.set(title, path);
  }
});

test("each page has exactly one h1 and no skipped heading levels", async ({ page }) => {
  for (const path of ["/", "/collections/all", "/products/classic-tee", "/cart", "/about", "/details", "/policies/returns", "/search?q=tee"]) {
    await page.goto(path);
    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((h) => Number(h.tagName[1])),
    );
    expect(levels.filter((l) => l === 1), `h1 count on ${path}`).toHaveLength(1);
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1], `heading jump on ${path}: ${levels.join(",")}`).toBeLessThanOrEqual(1);
    });
  }
});

test("animation is switched off when the visitor prefers reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const seconds = await page.evaluate(() => {
    const el = document.querySelector(".btn-primary, .btn-secondary, .chip, a");
    return el ? parseFloat(getComputedStyle(el).transitionDuration) : 0;
  });
  expect(seconds).toBeLessThan(0.01);
});
