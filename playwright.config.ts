import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { BLACK_FRIDAY_POPUP_STORAGE_KEY } from "./src/lib/black-friday";
import { WELCOME_POPUP_STORAGE_KEY } from "./src/lib/welcome/popup-storage";

// Local runs read the same gitignored .env.local the app uses (DATABASE_URL for the DB
// helpers in e2e/, the dev sign-in override, optional real Stripe test keys).
// Variables already set in the environment win. CI has no .env.local.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const port = process.env.E2E_PORT ?? "3000";
const baseURL = `http://localhost:${port}`;
// "start" serves a production build (what CI does); anything else runs `next dev`.
const useBuild = process.env.E2E_SERVER === "start";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    // Every test starts with the popups closed so they cannot cover other specs; e2e/welcome-popup.spec.ts
    // and e2e/black-friday-popup.spec.ts clear this.
    storageState: {
      cookies: [],
      origins: [
        { origin: new URL(baseURL).origin, localStorage: [
            { name: WELCOME_POPUP_STORAGE_KEY, value: String(Date.now()) },
            { name: BLACK_FRIDAY_POPUP_STORAGE_KEY, value: String(Date.now()) },
          ],
        },
      ],
    },
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next ${useBuild ? "start" : "dev"} -p ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Checkout success/cancel URLs and the dev sign-in override both key off the site URL.
    // Blank Klaviyo key: the tests must never create real subscribers (sign-ups are only logged).
    env: { NEXT_PUBLIC_SITE_URL: baseURL, KLAVIYO_PRIVATE_KEY: "" },
  },
});
