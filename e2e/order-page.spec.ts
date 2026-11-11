import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteTestOrder, insertTestOrder } from "./db";
import { devAuthIsAdmin } from "./env";

test.describe("private order page", () => {
  const created: number[] = [];
  test.afterAll(async () => {
    for (const id of created) await deleteTestOrder(id);
  });

  test("shows the order number, items, prices and total for a valid link", async ({ page }) => {
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "E2E Lemon Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 2 }],
    });
    created.push(order.id);

    await page.goto(`/orders/${order.viewToken}`);
    await expect(page.getByRole("heading", { level: 1, name: `Order MM-${order.id}` })).toBeVisible();
    await expect(page.getByText("E2E Lemon Tee")).toBeVisible();
    await expect(page.getByText("Black / M")).toBeVisible();
    await expect(page.getByText("Qty 2")).toBeVisible();
    await expect(page.getByText("$50.00").first()).toBeVisible(); // line price and subtotal
    await expect(page.getByText("$59.50")).toBeVisible(); // 50 + 8 shipping + 1.50 tax
    await expect(page.getByText("1 Test Lane")).toBeVisible();
    await expect(page.getByText(/email your tracking number as soon as your order ships/)).toBeVisible();

    // Private: not indexed, and no Referer sent from this page.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  });

  test("the totals are as wide as the item list on a phone", async ({ page }) => {
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      items: [{ name: "E2E Width Tee", variantLabel: "Black / M", unitPriceCents: 2500, quantity: 1 }],
    });
    created.push(order.id);

    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/orders/${order.viewToken}`);
    const list = await page.locator("ul.divide-y").first().boundingBox();
    const totals = await page.locator("dl").first().boundingBox();
    expect(Math.abs(totals!.width - list!.width)).toBeLessThanOrEqual(1);
  });

  test("shows the tracking number and a safe tracking link once shipped", async ({ page }) => {
    const order = await insertTestOrder({
      sessionId: `cs_e2e_${randomUUID()}`,
      trackingNumber: "9400100000000000000042",
      trackingUrl: "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000042",
      items: [{ name: "E2E Shipped Tee", variantLabel: "White / S", unitPriceCents: 1800, quantity: 1 }],
    });
    created.push(order.id);

    await page.goto(`/orders/${order.viewToken}`);
    await expect(page.getByText("9400100000000000000042")).toBeVisible();
    const track = page.getByRole("link", { name: "Track your package" });
    await expect(track).toHaveAttribute("rel", /noopener/);
    await expect(track).toHaveAttribute("rel", /noreferrer/);
  });

  test("an unknown or malformed token is a 404", async ({ page }) => {
    for (const token of [randomUUID(), "not-a-uuid"]) {
      const response = await page.goto(`/orders/${token}`);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }
  });
});

test.describe("admin email preview", { tag: "@dev-auth" }, () => {
  test("shows each email with its subject, preview and text version", async ({ page }) => {
    test.skip(!devAuthIsAdmin, "Needs DEV_AUTH_ADMIN=true (and the email in ADMIN_EMAILS) under `next dev`.");
    await page.goto("/admin/emails");
    await expect(page.getByRole("heading", { level: 1, name: "Emails" })).toBeVisible();
    for (const name of ["Order confirmation", "Order shipped", "Sold out, order refunded", "Password reset code"]) {
      await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
    }
    await expect(page.getByText(/^Subject:/).first()).toBeVisible();
    const frame = page.frameLocator('iframe[title="Order confirmation (preview)"]');
    await expect(frame.getByText("Thank you for your order")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Emails" })).toBeVisible();
  });
});
