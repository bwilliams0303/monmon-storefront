import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  customerIdByEmail,
  deleteTestCustomer,
  deleteTestOrder,
  insertTestCustomer,
  insertTestOrder,
} from "./db";
import { devAuthEnabled, devAuthUser } from "./env";

// Where the Cancel order button shows: on /orders/[token] for a GUEST order (the emailed link is
// their way in) and on /account/orders/[id] for the signed-in owner of an account order. It is
// only there inside the first hour, and it goes away by itself when the hour runs out.
// None of these cancel an order for real: that needs Stripe, and the refund path is covered by
// the unit tests with a fake Stripe.

const items = [{ name: "E2E Cancel Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 2 }];
const UNTIL = /You can cancel this order for a full refund until (\w{3} \d{1,2}, )?\d{1,2}:\d{2} [AP]M [A-Z]{3,4}/;
const PASSED = "Cancellation is open for 1 hour after ordering, and that time has passed for this order.";

const orders: number[] = [];
const customers: number[] = [];
test.afterAll(async () => {
  for (const id of orders) await deleteTestOrder(id);
  for (const id of customers) await deleteTestCustomer(id);
});

async function guestOrder(secondsAgo: number) {
  const order = await insertTestOrder({ sessionId: `cs_e2e_${randomUUID()}`, items, secondsAgo });
  orders.push(order.id);
  return order;
}

test.describe("the private order link (guest orders)", () => {
  test("shows the deadline and a two-step cancel inside the hour", async ({ page }) => {
    const order = await guestOrder(60);

    await page.goto(`/orders/${order.viewToken}`);

    await expect(page.getByRole("heading", { level: 1, name: `Order MM-${order.id}` })).toBeVisible();
    await expect(page.getByText(UNTIL)).toBeVisible();
    await page.getByRole("button", { name: "Cancel order" }).click();
    const confirm = page.getByRole("button", { name: "Yes, cancel and refund $59.50" });
    await expect(confirm).toBeVisible();
    await expect(page.getByText("It can't be undone.")).toBeVisible();

    await page.getByRole("button", { name: "Keep my order" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancel order" })).toBeVisible();
    // An account is welcome but not needed.
    await expect(page.getByText("You don't need an account for this order.")).toBeVisible();
    await expect(page.getByText("with e2e-buyer@example.com to keep your future orders together.")).toBeVisible();
  });

  test("has no cancel button once the hour is over, and says why", async ({ page }) => {
    const order = await guestOrder(2 * 3600);

    await page.goto(`/orders/${order.viewToken}`);

    await expect(page.getByRole("heading", { level: 1, name: `Order MM-${order.id}` })).toBeVisible();
    await expect(page.getByText(PASSED)).toBeVisible();
    await expect(page.getByRole("button", { name: /cancel/i })).toHaveCount(0);
    await expect(page.getByText(UNTIL)).toHaveCount(0);
  });

  test("the button disappears by itself when the hour runs out, without a reload", async ({ page }) => {
    test.setTimeout(90_000);
    // 20 seconds left when the page is made.
    const order = await guestOrder(3600 - 20);

    await page.goto(`/orders/${order.viewToken}`);
    await expect(page.getByRole("button", { name: "Cancel order" })).toBeVisible();
    await expect(page.getByText(UNTIL)).toBeVisible();

    await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0, { timeout: 40_000 });
    await expect(page.getByText(PASSED)).toBeVisible();
    await expect(page.getByText(UNTIL)).toHaveCount(0);

    // A reload agrees with the server: still no button.
    await page.reload();
    await expect(page.getByText(PASSED)).toBeVisible();
    await expect(page.getByRole("button", { name: /cancel/i })).toHaveCount(0);
  });

  test("an order that belongs to an account sends the visitor to the account (signing in first)", async ({ page }) => {
    const customerId = await insertTestCustomer(`e2e-sub-${randomUUID()}`, `e2e-${randomUUID()}@example.com`);
    customers.push(customerId);
    const order = await insertTestOrder({ sessionId: `cs_e2e_${randomUUID()}`, items, customerId });
    orders.push(order.id);

    await page.goto(`/orders/${order.viewToken}`);

    if (devAuthEnabled) {
      await expect(page).toHaveURL(/\/account$/); // the dev override is signed in
      await expect(page.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
    } else {
      await expect(page).toHaveURL(/\/auth\/login\?returnTo=%2Faccount/);
    }
    await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  });
});

test.describe("canceling from the account", { tag: "@dev-auth" }, () => {
  async function myCustomerId(page: Page): Promise<number> {
    await page.goto("/account"); // makes the dev user's customer row the first time
    const id = await customerIdByEmail(devAuthUser);
    if (id === null) throw new Error("The dev user has no customer row");
    return id;
  }

  async function myOrder(page: Page, secondsAgo: number) {
    const customerId = await myCustomerId(page);
    const order = await insertTestOrder({ sessionId: `cs_e2e_${randomUUID()}`, items, customerId, secondsAgo });
    orders.push(order.id);
    return order;
  }

  test("an order inside the hour shows the deadline and a two-step cancel", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    const order = await myOrder(page, 60);

    await page.goto(`/account/orders/${order.id}`);

    await expect(page.getByText(UNTIL)).toBeVisible();
    await page.getByRole("button", { name: "Cancel order" }).click();
    await expect(page.getByRole("button", { name: "Yes, cancel and refund $59.50" })).toBeVisible();
    await page.getByRole("button", { name: "Keep my order" }).click();
    await expect(page.getByRole("button", { name: "Cancel order" })).toBeVisible();
  });

  test("an order older than the hour has no cancel button and says why", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    const order = await myOrder(page, 2 * 3600);

    await page.goto(`/account/orders/${order.id}`);

    await expect(page.getByRole("heading", { level: 1, name: `Order MM-${order.id}` })).toBeVisible();
    await expect(page.getByText(PASSED)).toBeVisible();
    await expect(page.getByRole("button", { name: /cancel/i })).toHaveCount(0);
  });

  test("the All orders link sits above the order heading", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    const order = await myOrder(page, 2 * 3600);

    await page.goto(`/account/orders/${order.id}`);

    const back = await page.getByRole("link", { name: "All orders" }).boundingBox();
    const heading = await page.getByRole("heading", { level: 1, name: `Order MM-${order.id}` }).boundingBox();
    expect(back && heading && back.y + back.height <= heading.y).toBe(true);
  });

  test("the button disappears by itself when the hour runs out, without a reload", async ({ page }) => {
    test.skip(!devAuthEnabled, "Needs DEV_AUTH_USER under `next dev`.");
    test.setTimeout(90_000);
    const order = await myOrder(page, 3600 - 20);

    await page.goto(`/account/orders/${order.id}`);
    await expect(page.getByRole("button", { name: "Cancel order" })).toBeVisible();

    await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0, { timeout: 40_000 });
    await expect(page.getByText(PASSED)).toBeVisible();
    await expect(page.getByText(UNTIL)).toHaveCount(0);
  });
});
