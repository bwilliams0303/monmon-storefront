import { expect, test } from "@playwright/test";
import { createPool } from "../src/lib/db/connect";
import { devAuthIsAdmin } from "./env";

// Needs the dev sign-in override (see account-admin.spec.ts), so it is skipped under `next start`.
// The spec reorders real products, then puts every position back so the data is left as found.
test.describe("admin product order", { tag: "@dev-auth" }, () => {
  test("Move to top and Move later change the Shop All Featured order", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set (see README, e2e section).");
    const pool = createPool(url);
    const original = (await pool.query("select id, position from products order by id")).rows as {
      id: number;
      position: number;
    }[];

    try {
      // The 4th live product in the hand order, so "top" is a real change.
      const live = (
        await pool.query("select name, slug from products where status = 'active' order by position, id limit 4")
      ).rows as { name: string; slug: string }[];
      const [first, , , target] = live;

      await page.goto("/admin/products");
      await expect(page.getByText(/This is the order shoppers see in Shop All/)).toBeVisible();
      await page.getByRole("button", { name: `Move to top: ${target.name}` }).click();
      await expect(page.getByRole("button", { name: `Move to top: ${target.name}` })).toHaveCount(0);

      const firstCard = page.getByRole("main").locator('a[href^="/products/"]').first();
      await page.goto("/collections/all");
      await expect(firstCard).toHaveAttribute("href", `/products/${target.slug}`);

      await page.goto("/admin/products");
      await page.getByRole("button", { name: `Move later: ${target.name}` }).click();
      await expect(page.getByText(/^2 of \d+$/)).toBeVisible();
      await page.goto("/collections/all");
      // The product that was first before the move is first again, and the moved one is second.
      await expect(page.getByRole("main").locator('a[href^="/products/"]').first()).toHaveAttribute(
        "href",
        `/products/${first.slug}`,
      );
      await expect(page.getByRole("main").locator(`a[href="/products/${target.slug}"]`).first()).toBeVisible();
      const hrefs = await page.getByRole("main").locator('a[href^="/products/"]').evaluateAll((links) =>
        [...new Set(links.map((l) => l.getAttribute("href")))],
      );
      expect(hrefs.slice(0, 2)).toEqual([`/products/${first.slug}`, `/products/${target.slug}`]);
    } finally {
      for (const row of original) {
        await pool.query("update products set position = $1 where id = $2", [row.position, row.id]);
      }
      await pool.end();
    }
  });

  test("a search hides the move buttons and says why", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/products?q=tee");
    await expect(page.getByText("Clear the search to change the order.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Move/ })).toHaveCount(0);
  });
});
