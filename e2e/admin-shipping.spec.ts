import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteTestOrder, insertTestOrder } from "./db";
import { devAuthIsAdmin } from "./env";

// Needs the dev sign-in override (see account-admin.spec.ts), so it is skipped under `next start`.
test.describe("admin shipping weight and packages", { tag: "@dev-auth" }, () => {
  const skipReason = "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.";
  const created: number[] = [];
  test.afterAll(async () => {
    for (const id of created) await deleteTestOrder(id);
  });

  test("adds, edits and removes a package; 'Holds up to' is optional", async ({ page }) => {
    test.skip(!devAuthIsAdmin, skipReason);
    const name = `E2E mailer ${randomUUID().slice(0, 8)}`;
    await page.goto("/admin/packages");

    const add = page.getByRole("region", { name: "Add a package size" });
    await add.getByLabel("Name (for example, Small box)").fill(name);
    await add.getByLabel("Inside length (in)").fill("9");
    await add.getByLabel("Inside width (in)").fill("6");
    await add.getByLabel("Inside height (in)").fill("1");
    await add.getByLabel("Empty weight (oz)").fill("0.5");
    await add.getByRole("button", { name: "Add package" }).click();
    await expect(add.getByRole("status")).toHaveText("Package added.");

    await page.reload();
    const card = page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    await expect(card.getByLabel("Holds up to (oz)")).toHaveValue("");
    await expect(card.getByLabel("Empty weight (oz)")).toHaveValue("0.5");

    await card.getByLabel("Holds up to (oz)").fill("-4");
    await card.getByRole("button", { name: "Save changes" }).click();
    await expect(card.getByRole("alert")).toHaveText("Must be at least 0.1 oz");
    await card.getByLabel("Holds up to (oz)").fill("12");
    await card.getByRole("button", { name: "Save changes" }).click();
    await expect(card.getByText("Saved.")).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await card.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  });

  test("the order page explains the recommendation and saves or clears the weight from a scale", async ({ page }) => {
    test.skip(!devAuthIsAdmin, skipReason);
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      secondsAgo: 2 * 60 * 60, // past the customer's cancel window, so a label can be bought
      withMeasurements: { weightOz: 14, lengthIn: 11, widthIn: 9, heightIn: 2 },
      items: [{ name: "E2E Weighed Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 2 }],
    });
    created.push(order.id);

    await page.goto(`/admin/orders/${order.id}`);
    await expect(page.getByText("14 oz each")).toBeVisible();
    // Two sets: 28 oz and 396 in3 (the package is whichever smallest one fits).
    await expect(page.getByText(/Recommended: Items 1 lb 12 oz, about 396 in³ → /)).toBeVisible();
    await expect(page.getByText(/Label weight: contents 28 oz \+ package .* oz \+ 1 oz/)).toBeVisible();

    const weight = page.getByLabel("Actual weight (oz)");
    await weight.fill("heavy");
    await page.getByRole("button", { name: "Save weight" }).click();
    await expect(page.getByText("Enter a number")).toBeVisible();

    await weight.fill("41.5");
    await page.getByRole("button", { name: "Save weight" }).click();
    await expect(page.getByText("Scale weight saved.")).toBeVisible();
    await expect(page.getByText(/The label will use:.*2 lb 9.5 oz.*weight from your scale/)).toBeVisible();

    // Clearing empties the field and goes back to the calculated weight.
    await page.getByRole("button", { name: "Clear weight" }).click();
    await expect(page.getByText(/weight from your scale/)).toHaveCount(0);
    await expect(weight).toHaveValue("");
    await expect(page.getByRole("button", { name: "Clear weight" })).toHaveCount(0);
    await expect(page.getByText(/The label will use:/)).toBeVisible();
  });

  test("an order with an unmeasured item says so and offers no Buy label button", async ({ page }) => {
    test.skip(!devAuthIsAdmin, skipReason);
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      secondsAgo: 2 * 60 * 60,
      items: [{ name: "E2E Unmeasured Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    created.push(order.id);

    await page.goto(`/admin/orders/${order.id}`);
    await expect(page.getByText("Missing item size or weight.")).toBeVisible();
    await expect(page.getByText("No weight saved")).toBeVisible();
    await expect(page.getByRole("button", { name: "Buy label" })).toHaveCount(0);

    await page.goto("/admin/orders?filter=all");
    const row = page.getByRole("row").filter({ hasText: `MM-${order.id}` });
    await expect(row.getByText("Missing item size or weight")).toBeVisible();
  });

  test("a new size cannot be saved without a weight and folded size", async ({ page }) => {
    test.skip(!devAuthIsAdmin, skipReason);
    await page.goto("/admin/products");
    await page.getByRole("link", { name: "Limited Drop Jacket" }).first().click();

    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add", exact: true }) });
    await form.getByLabel("Color").fill("Green");
    await form.getByLabel("Size", { exact: true }).fill("XXL");
    await form.getByLabel("SKU").fill(`E2E-NOWEIGHT-${randomUUID().slice(0, 6)}`);
    await form.getByLabel("Price ($)").fill("98.00");
    await form.getByLabel("On hand").fill("1");
    // The weight and sizes are required fields, so the browser stops a blank form; wrong values get the site's message.
    await expect(form.getByLabel("Weight (oz)")).toHaveAttribute("required", "");
    await expect(form.getByLabel("Folded length (in)")).toHaveAttribute("required", "");
    await form.getByLabel("Weight (oz)").fill("heavy");
    await form.getByLabel("Folded length (in)").fill("0");
    await form.getByLabel("Folded width (in)").fill("70");
    await form.getByLabel("Folded height (in)").fill("two");
    await form.getByRole("button", { name: "Add", exact: true }).click();

    await expect(form.getByText(/Enter the weight in ounces/)).toBeVisible();
    await expect(form.getByText(/Enter the folded length in inches/)).toBeVisible();
    await expect(form.getByText(/Enter the folded width in inches/)).toBeVisible();
    await expect(form.getByText(/Enter the folded height in inches/)).toBeVisible();
    await expect(form.getByText("Measure one folded set, in inches.")).toBeVisible();
  });
});
