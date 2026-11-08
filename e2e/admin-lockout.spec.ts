import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequest, type APIRequestContext } from "@playwright/test";
import { devAuthEnabled } from "./env";

// The admin area is locked on the SERVER, not just hidden. This spec asks the running app for
// every /admin page and print route (found on disk, so new ones are covered) as a signed-out
// visitor and, under `next dev`, as an ordinary signed-in customer, and checks it is refused.
//
// Signed out and non-admin are simulated with two dev-only cookies (src/lib/auth/dev.ts) so one
// server covers both; they only exist under `next dev`, so the non-admin tests skip under
// `next start` (CI). Signed out needs nothing special (no cookies), so it runs everywhere.

const SIGNED_OUT = { name: "mm_dev_signed_out", value: "1" };
const NOT_ADMIN = { name: "mm_dev_not_admin", value: "1" };

const ADMIN_DIR = join(process.cwd(), "src", "app", "admin");

/** Every admin page and route handler as a URL path, dynamic segments filled with a concrete id. */
function adminPaths(dir = ADMIN_DIR, prefix = "/admin"): string[] {
  const here = readdirSync(dir).some((name) => /^(page\.tsx|route\.ts)$/.test(name)) ? [prefix] : [];
  const nested = readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .flatMap((name) => adminPaths(join(dir, name), `${prefix}/${name.replace(/^\[.+\]$/, "1")}`));
  return [...here, ...nested];
}
// A cold `next dev` compiles each page on its first request, so these walks can take a while.
test.setTimeout(240_000);

const PATHS = adminPaths().map((path) => (path.includes("/print/") ? `${path}?ids=1,2` : path));

test("finds the admin pages and the two print routes on disk", () => {
  expect(PATHS.length).toBeGreaterThanOrEqual(14);
  expect(PATHS).toEqual(
    expect.arrayContaining(["/admin", "/admin/orders/1", "/admin/orders/print/labels?ids=1,2", "/admin/orders/print/packing-slips?ids=1,2"]),
  );
});

async function visitor(playwright: { request: APIRequest }, baseURL: string, cookie?: { name: string; value: string }) {
  return playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: cookie ? { cookie: `${cookie.name}=${cookie.value}` } : {},
  });
}

/** Admin action ids from the build or dev manifest: { id, file, name }. Empty if no manifest exists yet. */
function adminActionIds(): { id: string; file: string; name: string }[] {
  for (const path of [".next/dev/server/server-reference-manifest.json", ".next/server/server-reference-manifest.json"]) {
    if (!existsSync(path)) continue;
    const manifest = JSON.parse(readFileSync(path, "utf8")) as {
      node?: Record<string, { filename?: string; exportedName?: string }>;
    };
    return Object.entries(manifest.node ?? {})
      .filter(([, action]) => /[\\/]admin[\\/]|returns[\\/]actions/.test(action.filename ?? ""))
      .map(([id, action]) => ({ id, file: action.filename ?? "", name: action.exportedName ?? "" }));
  }
  return [];
}

test.describe("signed out", () => {
  let request: APIRequestContext;
  test.beforeAll(async ({ playwright, baseURL }) => {
    // The dev cookie makes a dev-override server behave as signed out; a production build has no override anyway.
    request = await visitor(playwright, baseURL!, SIGNED_OUT);
  });
  test.afterAll(() => request.dispose());

  test("every admin page and print route redirects to Google sign-in and shows nothing", async () => {
    for (const path of PATHS) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect([302, 303, 307, 308], path).toContain(response.status());
      const location = response.headers()["location"] ?? "";
      expect(location, path).toContain("/auth/login");
      expect(location, path).toContain("provider=google");
      expect(response.headers()["content-type"] ?? "", path).not.toContain("application/pdf");
      expect(await response.text(), path).not.toContain('aria-label="Admin"');
    }
  });

  test("a forged server-action POST does not run", async () => {
    const actions = adminActionIds();
    test.skip(actions.length === 0, "No server-reference manifest yet (nothing compiled).");
    for (const { id, name } of actions) {
      const response = await request.post("/admin/orders", {
        maxRedirects: 0,
        headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component" },
        data: "[]",
      });
      expect(response.status(), `${name} (${id})`).toBeGreaterThanOrEqual(300);
      expect(response.status(), `${name} (${id})`).not.toBe(500);
    }
  });
});

test.describe("signed in as a customer (not an admin)", () => {
  test.skip(!devAuthEnabled, "Needs the DEV_AUTH_USER override under `next dev`.");

  let request: APIRequestContext;
  test.beforeAll(async ({ playwright, baseURL }) => {
    request = await visitor(playwright, baseURL!, NOT_ADMIN);
  });
  test.afterAll(() => request.dispose());

  test("every admin page and print route is a 404 with no admin content", async () => {
    for (const path of PATHS) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
      expect(response.headers()["content-type"] ?? "", path).not.toContain("application/pdf");
      const body = await response.text();
      expect(body, path).not.toContain('aria-label="Admin"');
      expect(body, path).not.toContain("Orders at a glance");
    }
  });

  test("the browser shows the not-found page, not the admin screen, and the header has no admin link", async ({ page, context, baseURL }) => {
    await context.addCookies([{ ...NOT_ADMIN, url: baseURL! }]);
    const response = await page.goto("/admin/orders");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("navigation", { name: "Admin" })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toHaveCount(0);
    for (const path of ["/", "/search"]) {
      await page.goto(path);
      await expect(page.locator('a[href^="/admin"]'), path).toHaveCount(0);
    }
  });

  test("a forged server-action POST is refused (the same request runs for a real admin)", async ({ playwright, baseURL }) => {
    const actions = adminActionIds();
    test.skip(actions.length === 0, "No server-reference manifest yet (nothing compiled).");
    const probe = actions.find((action) => action.name === "bulkResolveAttentionAction");
    test.skip(!probe, "bulkResolveAttentionAction is not in the manifest.");

    const post = (ctx: APIRequestContext, id: string, data: string) =>
      ctx.post("/admin/orders", {
        maxRedirects: 0,
        headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component" },
        data,
      });

    // Next answers a refused action with a 404 status, or with a 200 whose payload carries the 404
    // error thrown by requireAdmin() (the stream has already started). Either way the action body
    // did not run: its own errors (e.g. a TypeError from the empty arguments) never appear.
    const refused = async (response: Awaited<ReturnType<typeof post>>) =>
      response.status() === 404 ||
      (response.status() === 200 && (await response.text()).includes("NEXT_HTTP_ERROR_FALLBACK;404"));

    // Control: a dev admin (no cookie, DEV_AUTH_ADMIN=true) is NOT refused by the same request,
    // with an order id that does not exist so nothing changes.
    if (process.env.DEV_AUTH_ADMIN === "true") {
      const admin = await visitor(playwright, baseURL!);
      expect(await refused(await post(admin, probe!.id, "[[2147483000]]"))).toBe(false);
      await admin.dispose();
    }

    expect(await refused(await post(request, probe!.id, "[[2147483000]]"))).toBe(true);
    // Every other admin action, with empty arguments: refused too.
    for (const { id, name } of actions) {
      expect(await refused(await post(request, id, "[]")), `${name} (${id})`).toBe(true);
    }
  });
});

test.describe("the site header never shows an admin link", () => {
  test("signed out, on the home page", async ({ page, context, baseURL }) => {
    await context.addCookies([{ ...SIGNED_OUT, url: baseURL! }]);
    await page.goto("/");
    await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);
  });
});
