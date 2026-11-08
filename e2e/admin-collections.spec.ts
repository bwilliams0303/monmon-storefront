import { expect, test } from "@playwright/test";
import { devAuthIsAdmin } from "./env";

// Needs the dev sign-in override (see account-admin.spec.ts), so it is skipped under `next start`.
// Seed: Limited Drop Jacket is a draft in no collection, so changing its print here can't disturb
// the shop pages other specs read.
test.describe("admin collections: prints and cuts", { tag: "@dev-auth" }, () => {
  test("lists prints and cuts as separate groups with a plain explanation", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/collections");

    const prints = page.getByRole("region", { name: "Prints" });
    await expect(prints.getByText("The fabric pattern, such as Alpine Deer.")).toBeVisible();
    await expect(prints.getByRole("link", { name: "Alpine Deer" })).toBeVisible();
    await expect(prints.getByRole("link", { name: "Men", exact: true })).toHaveCount(0);

    const cuts = page.getByRole("region", { name: "Cuts" });
    await expect(cuts.getByText(/Who it's made for, such as Men or Baby/)).toBeVisible();
    for (const name of ["Women", "Men", "Kids", "Baby", "Dog"]) {
      await expect(cuts.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(cuts.getByRole("link", { name: "Alpine Deer" })).toHaveCount(0);

    // Essentials and New Arrivals are plain groups.
    await expect(page.getByRole("region", { name: "Other groups" }).getByRole("link", { name: "Essentials" })).toBeVisible();

    // The add form offers a print or a group, with Print first and chosen.
    await expect(page.getByRole("radio", { name: /^Print/ })).toBeChecked();
    await expect(page.getByRole("radio", { name: /^Other group/ })).not.toBeChecked();
    await expect(page.getByRole("radio", { name: /Cut/ })).toHaveCount(0);
  });

  test("a cut can't be renamed or deleted, only given a new description", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/collections");
    await page.getByRole("region", { name: "Cuts" }).getByRole("link", { name: "Dog", exact: true }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Dog" })).toBeVisible();
    await expect(page.getByText(/one of the store's fixed cuts/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Web address" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete collection" })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: /Description/ })).toBeEditable();
  });

  test("a new print can be added, given to a product with the Print select, and removed again", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    const name = `E2E Fern ${Date.now()}`;

    await page.goto("/admin/collections");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByText("Print", { exact: true })).toBeVisible();
    const collectionUrl = page.url();

    // Give the draft jacket this print and a cut from the product form.
    await page.goto("/admin/products");
    await page.getByRole("link", { name: /Limited Drop Jacket/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Limited Drop Jacket" })).toBeVisible();
    const print = page.locator('select[name="printId"]');
    const cut = page.locator('select[name="cutId"]');
    await expect(print.getByRole("option", { name: "None" })).toBeAttached();
    await expect(cut.getByRole("option", { name: "Dog" })).toBeAttached();
    // A cut is not offered as a print, and a print is not offered as a cut.
    await expect(print.getByRole("option", { name: "Men", exact: true })).toHaveCount(0);
    await expect(cut.getByRole("option", { name: "Alpine Deer" })).toHaveCount(0);

    await print.selectOption({ label: name });
    await cut.selectOption({ label: "Dog" });
    await page.getByRole("button", { name: "Save details" }).first().click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.reload();
    await expect(print).toHaveValue(/\d+/);
    await expect(print.locator("option:checked")).toHaveText(name);
    await expect(cut.locator("option:checked")).toHaveText("Dog");

    await page.goto(collectionUrl);
    await expect(page.getByRole("link", { name: "Limited Drop Jacket" })).toBeVisible();

    // Put the jacket back, then delete the print.
    await page.goto("/admin/products");
    await page.getByRole("link", { name: /Limited Drop Jacket/ }).first().click();
    await print.selectOption({ label: "None" });
    await cut.selectOption({ label: "None" });
    await page.getByRole("button", { name: "Save details" }).first().click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.goto(collectionUrl);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete collection" }).click();
    await expect(page).toHaveURL(/\/admin\/collections\?deleted=1/);
    await expect(page.getByRole("link", { name })).toHaveCount(0);
  });
});
