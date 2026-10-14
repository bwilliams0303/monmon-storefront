import { expect, test } from "@playwright/test";
import { activeHoldCount, releaseActiveHolds, variantBySku } from "./db";
import { hasRealStripeTestKey } from "./env";

// With the placeholder Stripe key, creating a Checkout Session fails. The shopper must see a
// friendly error and the stock hold taken a moment earlier must be released straight away.
// (With a real test key the button goes to Stripe instead: see stripe-checkout.spec.ts.)
test.skip(hasRealStripeTestKey, "A real Stripe test key is set; the placeholder-key flow does not apply.");

// Nothing else in the suite takes holds, so this variant is ours alone.
const SKU = "EH-BLA-M"; // Everyday Hoodie, Black / M

test("checkout with a placeholder Stripe key shows a friendly error and leaves no hold", async ({
  page,
}) => {
  const variant = await variantBySku(SKU);
  await releaseActiveHolds(variant.id);

  try {
    await page.goto("/products/everyday-hoodie?color=Black&size=M");
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
    await page.goto("/cart");

    await page.getByRole("button", { name: "Checkout" }).click();

    const error = page.getByRole("alert").filter({ hasText: "couldn't start checkout" });
    await expect(error).toBeVisible({ timeout: 30_000 });
    await expect(error).toContainText("nothing was charged");
    // Still on the cart page with the item kept.
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole("link", { name: "Everyday Hoodie" })).toBeVisible();

    expect(await activeHoldCount(variant.id)).toBe(0);
  } finally {
    await releaseActiveHolds(variant.id);
  }
});
