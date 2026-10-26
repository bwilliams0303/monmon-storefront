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
// See README, "Stripe checkout test". Stripe can change its hosted page markup; if a locator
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

// Stripe's hosted page labels its fields by accessible name (its old #email / #billingName ids are
// gone), so everything here uses role and label locators. Link is Stripe's saved-details wallet; the
// test must never sign in to it or save details to it:
//  - Signed in under the dev sign-in override (DEV_AUTH_USER in .env.local), the app passes the user's
//    email to Stripe. Stripe prefills it (no email field to fill) and, if that email is known to Link,
//    shows a "Confirm it's you" code prompt instead of the form. "Pay without Link" dismisses it.
//  - Otherwise the email field is empty, so we type a fresh e2e+<timestamp> address that Link has never
//    seen (test mode sends no receipt email), and untick "Save my information with Link" if offered.
// This works with the dev sign-in on or off, so the spec needs no special server setup.
async function fillStripeForm(page: Page, cardNumber: string) {
  const email = page.getByRole("textbox", { name: "Email" });
  const payWithoutLink = page.getByRole("button", { name: "Pay without Link" });
  const fullName = page.getByRole("textbox", { name: "Full name" });
  await expect(email.or(payWithoutLink).or(fullName).first()).toBeVisible({ timeout: 60_000 });

  if (await payWithoutLink.isVisible()) {
    await payWithoutLink.click();
  } else if (await email.isVisible()) {
    await email.fill(`e2e+${Date.now()}@example.com`);
  }

  // US shipping address (Stripe Tax wants a valid-looking ZIP for the state).
  await fullName.fill("E2E Test Buyer");
  const line1 = page.getByRole("textbox", { name: "Address line 1" });
  if (!(await line1.isVisible())) {
    await page.getByRole("button", { name: /enter address manually/i }).click();
  }
  await line1.fill("354 Oyster Point Blvd");
  await page.getByRole("textbox", { name: "City" }).fill("South San Francisco");
  await page.getByRole("combobox", { name: "State" }).selectOption({ label: "California" });
  await page.getByRole("textbox", { name: "ZIP" }).fill("94080");

  // Billing is "same as shipping" (the default), so only the card is needed here.
  await page.getByRole("textbox", { name: "Card number" }).fill(cardNumber);
  await page.getByRole("textbox", { name: "Expiration" }).fill("12 / 34");
  await page.getByRole("textbox", { name: "Credit or debit card CVC/CVV" }).fill("123");

  const saveWithLink = page.getByRole("checkbox", { name: /save my information with link/i });
  if (await saveWithLink.isVisible()) await saveWithLink.uncheck();
}

// Clicking Pay while Stripe is still recalculating tax for the new address does nothing, so wait
// for the button to be enabled and the form to go quiet first.
async function pay(page: Page) {
  const button = page.getByRole("button", { name: "Pay", exact: true });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(2_000);
  await button.click();
}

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
  await pay(page);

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
  await pay(page);

  await expect(page.getByText(/card was declined/i)).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/checkout\.stripe\.com/);
});
