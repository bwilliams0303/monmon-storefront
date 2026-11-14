// Runs the scheduled job (every 15 minutes in AWS) one time from your laptop: `npm run job:run`. Use it to watch a
// thank-you code switch on (make a test order, then set its code's start time to the past with
// the admin or SQL) without waiting for the cron in AWS. Reads DATABASE_URL and the Stripe key
// from .env.local like the app does. Not part of the Lambda or the Next.js app.
import { reportError } from "../lib/monitoring";
import { handler } from "./expire-holds";

async function main() {
  console.log(JSON.stringify(await handler(), null, 2));
}

main().catch((error) => {
  reportError(error, { label: "job:run failed" });
  process.exit(1);
});
