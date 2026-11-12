import { expect, test, type Locator, type Page } from "@playwright/test";

// The header's Help dropdown and the Size / Sort menus on the shop pages share one set of rules
// (src/components/use-dismissable.ts): a button toggles the panel, Escape closes it and puts focus
// back on the button, a click outside closes it, and moving focus out of it closes it.

type Menu = { name: string; open: (page: Page) => Promise<{ button: Locator; panel: Locator }> };

const menus: Menu[] = [
  {
    name: "Help dropdown (header, desktop)",
    open: async (page) => {
      await page.setViewportSize({ width: 1440, height: 800 });
      await page.goto("/");
      const button = page.getByRole("button", { name: "Help", exact: true });
      return { button, panel: page.locator("#help-menu") };
    },
  },
  {
    name: "Size menu (shop page)",
    open: async (page) => {
      await page.setViewportSize({ width: 1440, height: 800 });
      await page.goto("/collections/all");
      const button = page.getByRole("button", { name: /^Size/ });
      return { button, panel: page.locator(`#${await button.getAttribute("aria-controls")}`) };
    },
  },
  {
    name: "Sort menu (shop page)",
    open: async (page) => {
      await page.setViewportSize({ width: 1440, height: 800 });
      await page.goto("/collections/all");
      const button = page.getByRole("button", { name: /^Sort/ });
      return { button, panel: page.locator(`#${await button.getAttribute("aria-controls")}`) };
    },
  },
];

for (const menu of menus) {
  test.describe(menu.name, () => {
    test("opens on click and closes on a second click", async ({ page }) => {
      const { button, panel } = await menu.open(page);
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(panel).toBeHidden();
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(panel).toBeVisible();
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(panel).toBeHidden();
    });

    test("Escape closes it and returns focus to its button", async ({ page }) => {
      const { button, panel } = await menu.open(page);
      await button.click();
      await panel.getByRole("link").first().focus();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(button).toBeFocused();
    });

    test("a click outside closes it", async ({ page }) => {
      const { button, panel } = await menu.open(page);
      await button.click();
      await expect(panel).toBeVisible();
      await page.mouse.click(5, 400);
      await expect(panel).toBeHidden();
      await expect(button).toHaveAttribute("aria-expanded", "false");
    });

    test("tabbing out of the last option closes it", async ({ page }) => {
      const { button, panel } = await menu.open(page);
      await button.click();
      await panel.getByRole("link").last().focus();
      await page.keyboard.press("Tab");
      await expect(panel).toBeHidden();
    });

    test("Escape does nothing while it is closed", async ({ page }) => {
      const { button, panel } = await menu.open(page);
      await button.focus();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(button).toBeFocused();
    });
  });
}
