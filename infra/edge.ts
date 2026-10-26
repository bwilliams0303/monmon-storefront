// What runs at the edge, in CloudFront Functions in front of the site (code: infra/edge-code.ts).
//
// Every deployed stage:
// - Origin lock. The server's Lambda function URL is public, and SST's "oac" protection modes break
//   POST server actions, the Stripe webhook and the 4 MB admin uploads, so they are not used. Instead
//   CloudFront adds a secret header to every request and src/proxy.ts rejects any request without it.
//   Someone who finds the Lambda URL and calls it directly gets a 403. (The CloudFront distribution's
//   own *.cloudfront.net address is blocked by SST with a 403; on staging the password check runs
//   first, so most paths there answer 401 instead. Either way nothing is served.)
//   The secret is an HMAC of PasswordResetSecret, so there is nothing new to set: rotating
//   PasswordResetSecret rotates it too. It is passed to the server function as ORIGIN_VERIFY_SECRET.
//   The image optimizer function and the cron function are not behind this: they serve no pages,
//   and the cron has no URL.
// - Trusted client IP. The same function writes the address CloudFront saw into `x-monmon-client-ip`,
//   overwriting anything the visitor sent. The rate limiter keys on it (src/lib/rate-limit/client-ip.ts).
// - Static files (/_next/static, served from S3) get nosniff and HSTS, which the Lambda adds to its own pages.
//
// Staging only: the team username and password, checked first. It is for the development team only,
// not the public. Every request (pages, assets, images, server actions) must carry the staging
// username and password. The check runs before anything reaches Lambda or the database. Browsers show
// a sign-in box once and then remember it.
//
// Two paths skip the password, because their callers can't send one and are checked another way:
// - /api/webhooks/stripe: Stripe signs every event, and the route rejects a bad signature.
// - /email-images/<n>.jpg and /brand/<name>.png: the product photos and logo that order emails
//   load from the reader's mail client. Both are public on the live site anyway.
//
// The password is the StagingPassword secret, set once by the owner (docs/DEPLOYMENT.md):
//   npx sst secret set StagingPassword <a long random password> --stage staging
// The deploy fails until it is set. Other stages declare no secret and get no password check.
import { createHmac } from "node:crypto";
import { passwordResetSecret } from "./secrets";
import { viewerRequestCode, viewerResponseCode } from "./edge-code";

/** The username the team types at the staging sign-in box. */
export const STAGING_USERNAME = "monmon";

/** Domain separation: the same key signs password-reset codes elsewhere, never this label. */
const ORIGIN_VERIFY_LABEL = "monmon cloudfront origin verify v1";

/** Passed to the server function as ORIGIN_VERIFY_SECRET (infra/web.ts) and put in the CloudFront function. */
export const originVerifySecret = passwordResetSecret.value.apply((key) =>
  createHmac("sha256", key).update(ORIGIN_VERIFY_LABEL).digest("hex"),
);

const stagingAuthorization =
  $app.stage === "staging"
    ? new sst.Secret("StagingPassword").value.apply(
        (password) => `Basic ${Buffer.from(`${STAGING_USERNAME}:${password}`).toString("base64")}`,
      )
    : undefined;

/** The `edge` option for the site. */
export const siteEdge = {
  viewerRequest: {
    injection: $resolve({ originVerify: originVerifySecret, stagingAuthorization }).apply(viewerRequestCode),
  },
  viewerResponse: { injection: viewerResponseCode() },
};
