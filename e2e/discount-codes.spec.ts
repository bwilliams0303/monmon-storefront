import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  customerIdByEmail,
  deleteTestDiscountCode,
  deleteTestOrder,
  insertTestDiscountCode,
  insertTestOrder,
  setOrderDiscountCode,
} from "./db";
import { devAuthEnabled, devAuthUser } from "./env";

// Discount codes are entered in the cart (the Stripe page has no code box). Codes are seeded straight
// in the database, so nothing here talks to Stripe. The guest tests need the dev sign-in override OFF
// (run them with `DEV_AUTH_USER= npm run test:e2e -- discount-codes`); the signed-in tests need it ON.
// Every Apply click counts against a per-IP limit shared by the whole suite (10 per 10 minutes), so
// each test applies as few codes as it can.

const GENERIC = "That code isn't valid or has already been used.";

const run = randomUUID().slice(0, 6).toUpperCase();
const codeIds: number[] = [];
const orderIds: number[] = [];

async function seedCode(suffix: string, input: Parameters<typeof insertTestDiscountCode>[0]["kind"], extra: { percentOff?: number; amountOffCents?: number }) {
  const code = `E2E${run}${suffix}`;
  const id = await insertTestDiscountCode({ code, kind: input, ...extra });
  codeIds.push(id);
  return { code, id };
}

test.afterAll(async () => {
  for (const id of orderIds) await deleteTestOrder(id);
  for (const id of codeIds) await deleteTestDiscountCode(id);
});

async function openCartWithItem(page: Page) {
  await page.goto("/products/pocket-tee?color=Navy&size=M");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  await page.goto("/cart");
}

const summary = (page: Page) => page.getByRole("complementary", { name: "Order summary" });

async function apply(page: Page, code: string) {
  await summary(page).getByLabel("Discount code").fill(code);
  await summary(page).getByRole("button", { name: "Apply" }).click();
}

test("the cart has a Discount code box, and the Stripe page is not where codes go", async ({ page }) => {
  await openCartWithItem(page);
  await expect(summary(page).getByLabel("Discount code")).toBeVisible();
  await expect(summary(page).getByRole("button", { name: "Apply" })).toBeVisible();
});

test("an unknown code gets the one generic message and is not applied", async ({ page }) => {
  await openCartWithItem(page);
  await apply(page, `NOSUCH${run}`);
  const error = summary(page).getByRole("alert").filter({ hasText: GENERIC });
  await expect(error).toBeVisible();
  const field = summary(page).getByLabel("Discount code");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  // The typed text stays so a typo can be fixed.
  await expect(field).toHaveValue(`NOSUCH${run}`);
  await expect(summary(page).getByRole("button", { name: /^Remove discount code/ })).toHaveCount(0);
});

test.describe("as a guest", () => {
  test.skip(devAuthEnabled, "The dev sign-in override signs everyone in; run with DEV_AUTH_USER= for these.");

  test("a promo code asks the guest to sign in, with a Sign in link", async ({ page }) => {
    const promo = await seedCode("P", "promo", { percentOff: 10 });
    await openCartWithItem(page);
    await apply(page, promo.code.toLowerCase());
    await expect(summary(page).getByRole("alert").filter({ hasText: "Sign in to use this code" })).toBeVisible();
    await expect(summary(page).getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/auth/login?returnTo=%2Fcart",
    );
    // Not applied.
    await expect(summary(page).getByRole("button", { name: /^Remove discount code/ })).toHaveCount(0);
  });

  test("a guest can apply a store credit code, see what it is worth, and remove it", async ({ page }) => {
    const credit = await seedCode("C", "store_credit", { amountOffCents: 1000 });
    await openCartWithItem(page);
    await apply(page, credit.code);

    await expect(summary(page).getByText(`${credit.code}: $10.00 off`)).toBeVisible();
    await expect(summary(page).getByText(/final discount is confirmed at checkout/i)).toBeVisible();
    await expect(summary(page).getByLabel("Discount code")).toHaveCount(0);

    // It survives a reload (it lives in a cookie next to the cart).
    await page.reload();
    await expect(summary(page).getByText(`${credit.code}: $10.00 off`)).toBeVisible();

    await summary(page).getByRole("button", { name: `Remove discount code ${credit.code}` }).click();
    await expect(summary(page).getByLabel("Discount code")).toBeVisible();
    await expect(summary(page).getByText(`${credit.code}: $10.00 off`)).toHaveCount(0);
  });

  test("a store credit bigger than the items is shown capped at the subtotal, with a note", async ({ page }) => {
    const credit = await seedCode("B", "store_credit", { amountOffCents: 999_900 });
    await openCartWithItem(page);
    await apply(page, credit.code);

    await expect(summary(page).getByText(new RegExp(`${credit.code}: \\$\\d{1,3}\\.\\d{2} off`))).toBeVisible();
    await expect(summary(page).getByText(`${credit.code}: $9,999.00 off`)).toHaveCount(0);
    await expect(summary(page).getByText(/The rest stays as store credit; we'll email you a new code for it/)).toBeVisible();
  });

  test("a code used by a guest order is refused for the next guest", async ({ page }) => {
    const credit = await seedCode("U", "thank_you", { percentOff: 10 });
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "E2E Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    orderIds.push(order.id);
    await setOrderDiscountCode(order.id, credit.id);

    await openCartWithItem(page);
    await apply(page, credit.code);
    await expect(summary(page).getByRole("alert").filter({ hasText: GENERIC })).toBeVisible();
  });
});

test.describe("signed in", () => {
  test.skip(!devAuthEnabled, "Needs the dev sign-in override (DEV_AUTH_USER) under `next dev`.");

  test("a promo code applies, can be removed, and is refused after the account has used it", async ({ page }) => {
    const promo = await seedCode("S", "promo", { percentOff: 15 });
    await openCartWithItem(page);
    await apply(page, promo.code);
    await expect(summary(page).getByText(`${promo.code}: 15% off`)).toBeVisible();

    await summary(page).getByRole("button", { name: `Remove discount code ${promo.code}` }).click();
    await expect(summary(page).getByLabel("Discount code")).toBeVisible();

    // The account now has an order that used the code, so a second use is refused.
    const customerId = await customerIdByEmail(devAuthUser);
    expect(customerId, "Applying a code made the dev user's customers row").not.toBeNull();
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      customerId: customerId ?? undefined,
      items: [{ name: "E2E Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    orderIds.push(order.id);
    await setOrderDiscountCode(order.id, promo.id);

    await apply(page, promo.code);
    await expect(summary(page).getByRole("alert").filter({ hasText: GENERIC })).toBeVisible();
  });

  test("checkout refuses a code that became invalid, takes it off the cart and charges nothing", async ({ page }) => {
    const promo = await seedCode("K", "promo", { percentOff: 20 });
    await openCartWithItem(page);
    await apply(page, promo.code);
    await expect(summary(page).getByText(`${promo.code}: 20% off`)).toBeVisible();

    // Meanwhile this account uses the code on another order.
    const customerId = await customerIdByEmail(devAuthUser);
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      customerId: customerId ?? undefined,
      items: [{ name: "E2E Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    orderIds.push(order.id);
    await setOrderDiscountCode(order.id, promo.id);

    // The cart page itself already warns once the code is no longer valid.
    await page.reload();
    await expect(summary(page).getByRole("alert").filter({ hasText: GENERIC })).toBeVisible();

    await page.getByRole("button", { name: "Checkout" }).click();
    const refusal = page.getByRole("alert").filter({ hasText: /took it off your cart/i });
    await expect(refusal).toBeVisible();
    await expect(refusal).toContainText("nothing was charged");
    await expect(page).toHaveURL(/\/cart$/); // never sent on to Stripe
    await expect(summary(page).getByLabel("Discount code")).toBeVisible();
    await expect(summary(page).getByRole("button", { name: /^Remove discount code/ })).toHaveCount(0);
  });
});
