import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteTestOrder, insertTestOrder } from "./db";
import { devAuthIsAdmin } from "./env";

// Needs the dev sign-in override (see account-admin.spec.ts), so it is skipped under `next start`.
test.describe("admin returns", { tag: "@dev-auth" }, () => {
  const created: number[] = [];
  test.afterAll(async () => {
    for (const id of created) await deleteTestOrder(id);
  });

  test("shows the Returns section with the form and a review step before anything is saved", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      trackingNumber: "9400100000000000000077",
      items: [{ name: "E2E Return Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 2 }],
    });
    created.push(order.id);

    await page.goto(`/admin/orders/${order.id}`);
    const section = page.getByRole("region", { name: "Returns" });
    await expect(section).toBeVisible();
    await expect(section.getByText("No returns on this order.")).toBeVisible();
    await expect(section.getByRole("button", { name: "Email a prepaid return label" })).toBeVisible();
    // The label is for any approved return, not only our mistakes.
    await expect(section.getByText(/Send this only after you've approved the return\. The shop pays for the label/)).toBeVisible();
    await expect(section.getByText(/our mistakes only/i)).toHaveCount(0);

    // Nothing chosen yet.
    await expect(section.getByText("Choose the items to see the amount.")).toBeVisible();
    await section.getByRole("button", { name: "Review return" }).click();
    await expect(section.getByRole("alert")).toHaveText("Choose at least one item to return.");

    // One of two shirts, changed their mind: the unworn box is required.
    await section.getByRole("spinbutton").fill("1");
    await expect(section.getByText("Store credit: $25.65")).toBeVisible(); // $25.00 + its share of the item tax
    await section.getByRole("button", { name: "Review return" }).click();
    await expect(section.getByRole("alert")).toContainText("unworn, unwashed");

    await section.getByLabel(/Unworn, unwashed, tags attached/).check();
    await expect(section.getByLabel("Put these items back in stock")).toBeChecked();
    // Refunds to the card are not offered for a change of mind.
    await expect(section.getByRole("radio")).toHaveCount(0);

    await section.getByRole("button", { name: "Review return" }).click();
    const review = section.getByRole("group", { name: "Review the return" });
    await expect(review).toContainText("Give e2e-buyer@example.com $25.65 of store credit");
    await expect(review).toContainText("These items go back in stock.");
    await expect(review.getByRole("button", { name: "Confirm and send store credit" })).toBeVisible();

    // Going back and picking our mistake offers the card refund and turns restocking off.
    await review.getByRole("button", { name: "Go back" }).click();
    await section.getByLabel("Why are they coming back?").selectOption("damaged");
    await expect(section.getByRole("radio")).toHaveCount(2);
    await expect(section.getByLabel("Put these items back in stock")).not.toBeChecked();
    await section.getByRole("radio", { name: /Refund to card/ }).check();
    await expect(section.getByLabel(/Also refund the original shipping/)).toBeVisible();
    await expect(section.getByText("Refund to card: $25.65")).toBeVisible();
    await section.getByLabel(/Also refund the original shipping/).check();
    // $25.65 + $8.00 shipping + its share of the tax ($1.50 - $1.29 = $0.21)
    await expect(section.getByText("Refund to card: $33.86")).toBeVisible();
  });

  test("an order that has not shipped cannot have a return recorded", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "E2E Unshipped Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    created.push(order.id);

    await page.goto(`/admin/orders/${order.id}`);
    const section = page.getByRole("region", { name: "Returns" });
    await expect(section.getByText("A return can be recorded once the order has shipped.")).toBeVisible();
    await expect(section.getByRole("button", { name: "Review return" })).toHaveCount(0);
  });
});

test.describe("returns policy page", () => {
  test("describes cancelling, store credit and our mistakes", async ({ page }) => {
    await page.goto("/policies/returns");
    await expect(page.getByRole("heading", { level: 1, name: "Returns & refunds" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Cancel within 1 hour for a full refund" })).toBeVisible();
    await expect(page.getByText(/sign in, open the order in your account and select Cancel order/)).toBeVisible();
    await expect(page.getByText(/select View your order in your order confirmation email, then select Cancel order/)).toBeVisible();
    await expect(page.getByText(/You don't need an account/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Returns for store credit" })).toBeVisible();
    await expect(page.getByText(/unworn and unwashed/)).toBeVisible();
    await expect(page.getByText(/worn or washed, and items with the tags removed/)).toBeVisible();
    await expect(page.getByText(/It never expires/)).toBeVisible();
    await expect(page.getByText(/Treat the code like cash/)).toBeVisible();
    await expect(page.getByText(/Original shipping is not included/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Damaged, defective or wrong items" })).toBeVisible();
    await expect(page.getByText(/photos of the item with the tag still attached/)).toBeVisible();
    await expect(page.getByText(/prepaid return label/).first()).toBeVisible();
    // Help goes through the contact form (no email address anywhere on the page).
    await expect(page.getByRole("main").locator('a[href="/contact?topic=returns"]').first()).toBeVisible();
    await expect(page.getByRole("main").locator('a[href="/contact?topic=damaged"]').first()).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  });
});
