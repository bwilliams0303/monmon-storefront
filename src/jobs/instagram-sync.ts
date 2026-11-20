// Runs in its own Lambda once a day (see infra/cron.ts), NOT inside Next.js. Same rules as
// expire-holds.ts: no "server-only" imports, no "@/" imports, relative paths only.
import { drizzle } from "drizzle-orm/neon-serverless";
import { z } from "zod";
import { createPool } from "../lib/db/connect";
import * as schema from "../lib/db/schema";
import { reportError } from "../lib/monitoring";
import { flushVendor } from "../lib/monitoring/vendor";
import { loadSecrets } from "../lib/secrets/load.ts";
import { runInstagramSync } from "../lib/social/run";
import type { InstagramSyncResult } from "../lib/social/instagram-sync";
import { initCronSentry } from "./sentry";

const env = z.object({
  DATABASE_URL: z.string().min(1),
  PASSWORD_RESET_SECRET: z.string().min(32),
  // Optional: missing, empty or the "not-set" placeholder means Instagram is not connected yet.
  INSTAGRAM_ACCESS_TOKEN: z.string().optional(),
  IMAGES_BUCKET: z.string().min(1),
  IMAGES_CDN_URL: z.string().min(1),
  AWS_REGION: z.string().optional(),
  // Local runs only.
  S3_ENDPOINT: z.string().optional(),
});

/**
 * Lambda entry point. A sync problem (Instagram down, token dead) is a result, not a crash: it is
 * logged and shown on the admin page, and the next day's run tries again. Only bad configuration throws.
 */
export async function handler(): Promise<InstagramSyncResult> {
  initCronSentry();
  try {
    await loadSecrets();
    const config = env.parse(process.env);
    const pool = createPool(config.DATABASE_URL);
    try {
      const result = await runInstagramSync({
        db: drizzle({ client: pool, schema }),
        config: {
          bucket: config.IMAGES_BUCKET,
          cdnUrl: config.IMAGES_CDN_URL,
          region: config.AWS_REGION,
          endpoint: config.S3_ENDPOINT,
        },
        secret: config.PASSWORD_RESET_SECRET,
        seedToken: config.INSTAGRAM_ACCESS_TOKEN,
      });
      console.info(JSON.stringify({ job: "instagram-sync", ...result }));
      return result;
    } finally {
      await pool.end();
    }
  } catch (error) {
    reportError(error, { label: "Instagram sync crashed" });
    throw error;
  } finally {
    await flushVendor();
  }
}
