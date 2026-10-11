import { expect, test, type Page } from "@playwright/test";
import {
  holdsByStatus,
  orderItemCount,
  releaseActiveHolds,
  setStock,
  variantBySku,
} from "./db";
import { stripeE2eEnabled } from "./env";

// Real checkout against Stripe's hosted page in TEST MODE, using Stripe's published test cards.
// Skipped unless STRIPE_SECRET_KEY is a real sk_test_ key (not the placeholder) AND E2E_STRIPE=1.
// Set E2E_STRIPE_WEBHOOKS=1 as well when `stripe listen --forward-to localhost:<port>/api/webhooks/stripe`
// is running (with its signing secret as STRIPE_WEBHOOK_SECRET) to also check the order, stock and holds.
// See README, "Stripe checkout test". Stripe can change its hosted page markup; if a selector
// breaks, update this file.
test.skip(!stripeE2eEnabled, "Needs a real sk_test_ key and E2E_STRIPE=1.");
test.describe.configure({ mode: "serial" });

const SKU = "PT-NAV-M"; // Pocket Tee, Navy / M ($32)
const withWebhooks = process.env.E2E_STRIPE_WEBHOOKS === "1";

async function startCheckout(page: Page) {
  await page.goto("/products/pocket-tee?color=Navy&size=M");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  await page.goto("/cart");
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
}

async function fillStripeForm(page: Page, cardNumber: string) {
  await page.locator("#email").fill("e2e-buyer@example.com");
  await page.locator("#cardNumber").fill(cardNumber);
  await page.locator("#cardExpiry").fill("12 / 34");
  await page.locator("#cardCvc").fill("123");
  await page.locator("#billingName").fill("E2E Test Buyer");
  // US shipping address (Stripe Tax wants a valid-looking ZIP for the state).
  const line1 = page.locator("#shippingAddressLine1");
  if (!(await line1.isVisible())) {
    const manual = page.getByRole("button", { name: /enter address manually/i });
    if (await manual.isVisible()) await manual.click();
  }
  await line1.fill("354 Oyster Point Blvd");
  await page.locator("#shippingLocality").fill("South San Francisco");
  await page.locator("#shippingAdministrativeArea").selectOption("CA");
  await page.locator("#shippingPostalCode").fill("94080");
}

const payButton = (page: Page) => page.getByTestId("hosted-payment-submit-button");

test.afterEach(async () => {
  // A declined or abandoned attempt must not keep the variant held for 15 minutes.
  await releaseActiveHolds((await variantBySku(SKU)).id);
});

test("card 4242 pays, lands on the success page, and (with webhooks) creates the order", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const variant = await variantBySku(SKU);
  const stockBefore = variant.stock;
  const ordersBefore = await orderItemCount(variant.id);
  const convertedBefore = (await holdsByStatus(variant.id)).converted ?? 0;

  await startCheckout(page);
  await fillStripeForm(page, "4242 4242 4242 4242");
  await payButton(page).click();

  await page.waitForURL(/\/checkout\/success\?session_id=/, { timeout: 90_000 });
  await expect(
    page.getByRole("heading", { level: 1, name: "Thank you for being part of Mon Mon" }),
  ).toBeVisible();

  if (!withWebhooks) return;
  try {
    await expect
      .poll(async () => (await variantBySku(SKU)).stock, { timeout: 60_000 })
      .toBe(stockBefore - 1);
    expect(await orderItemCount(variant.id)).toBe(ordersBefore + 1);
    expect((await holdsByStatus(variant.id)).converted ?? 0).toBe(convertedBefore + 1);
  } finally {
    // The sale is real in the local DB; put the unit back so the next run starts the same.
    await setStock(variant.id, stockBefore);
  }
});

test("card 4000 0000 0000 0002 is declined and stays on Stripe", async ({ page }) => {
  test.setTimeout(120_000);
  await startCheckout(page);
  await fillStripeForm(page, "4000 0000 0000 0002");
  await payButton(page).click();

  await expect(page.getByText(/card was declined/i)).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
});
