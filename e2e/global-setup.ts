import { clearRateLimits } from "./db";

/** Runs once before the suite: start every run with fresh rate-limit counters. */
export default async function globalSetup() {
  if (process.env.DATABASE_URL) await clearRateLimits();
}
