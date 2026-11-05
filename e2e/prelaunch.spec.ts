import { expect, test } from "@playwright/test";

// Prelaunch mode is read from the environment the server runs in, so start it with
// `PRELAUNCH=true KLAVIYO_PRIVATE_KEY="" npm run test:e2e` (a blank key means nothing reaches
// Klaviyo: the join route logs "not sent" and succeeds). Skipped in a normal run.
test.skip(process.env.PRELAUNCH !== "true", "Run with PRELAUNCH=true to test prelaunch mode.");

test.describe("the signup page", () => {
  test("shows the approved copy and none of the shop", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Matching family pajamas, baby to adult")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thanks for finding us early.");
    await expect(
      page.getByText(
        "Join our email list to hear the moment Mon Mon launches, and get exclusive offers you'll only find in your inbox.",
      ),
    ).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.getByRole("button", { name: "Join the list" })).toBeVisible();
    await expect(page.getByText(/Emails about our launch, new prints and exclusive offers\. Unsubscribe any time\./)).toBeVisible();
    await expect(page.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/policies/privacy");
    await expect(page.getByText("© 2026 Mon Mon LLC")).toBeVisible();

    // No site header, cart, sign-in, shop link or announcement bar.
    await expect(page.locator("header")).toHaveCount(0);
    for (const name of ["Cart", "Sign in", "Shop all", "Account"]) {
      await expect(page.getByRole("link", { name })).toHaveCount(0);
    }
    await expect(page.getByRole("region", { name: "Store notice" })).toHaveCount(0);
  });

  test("shows an error for an invalid email", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Email address").fill("not-an-email");
    await page.getByRole("button", { name: "Join the list" }).click();
    // (Next adds its own route announcer with role="alert", so find ours by id.)
    await expect(page.locator("#join-error")).toHaveText("Enter an email address like name@example.com.");
    await expect(page.getByLabel("Email address")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thanks for finding us early.");
  });

  test("swaps to the thank-you message for a valid email and moves focus to the heading", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Email address").fill("someone@example.com");
    await page.getByRole("button", { name: "Join the list" }).click();

    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText("You're on the list.");
    await expect(heading).toBeFocused();
    await expect(
      page.getByText("We'll email you the moment Mon Mon launches. Thanks for being here early."),
    ).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("You're on the list.");
    await expect(page.getByRole("button", { name: "Join the list" })).toHaveCount(0);
    await expect(page.getByLabel("Email address")).toHaveCount(0);
    await expect(page.getByText("Unsubscribe any time")).toHaveCount(0);
  });

  test("a filled honeypot looks like a success", async ({ request, baseURL }) => {
    const response = await request.post("/api/join", {
      headers: { origin: baseURL! },
      form: { email: "bot@example.com", company: "Acme" },
    });
    expect(await response.json()).toEqual({ status: "joined" });
  });
});

test.describe("everything else is closed", () => {
  for (const path of ["/cart", "/admin", "/collections/all"]) {
    test(`${path} lands on the signup page`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thanks for finding us early.");
    });
  }

  test("the redirect is temporary and never cached", async ({ request }) => {
    const response = await request.get("/admin", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()["cache-control"]).toBe("no-store");
  });

  test("a request with a next-action header is refused", async ({ request }) => {
    for (const path of ["/", "/cart", "/api/join"]) {
      const response = await request.post(path, { headers: { "next-action": "00abc123" }, data: "[]" });
      expect(response.status(), path).toBe(403);
    }
  });

  test("other posts are refused", async ({ request }) => {
    expect((await request.post("/cart", { form: { a: "b" } })).status()).toBe(403);
  });
});

test.describe("the policy pages", () => {
  test("load, with a way home", async ({ page }) => {
    await page.goto("/policies/privacy");
    await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
    await expect(page.getByText(/Klaviyo/).first()).toBeVisible();
    await page.getByRole("link", { name: "Mon Mon, home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thanks for finding us early.");
  });
});
