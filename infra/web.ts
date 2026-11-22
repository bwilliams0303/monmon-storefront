import { sentryDsn } from "./secrets";
import { WEB_SECRETS } from "./secret-names";
import { secretAccess } from "./parameters";
import { imagesBucket, imagesCdnUrl, imagesWritePath, socialWritePath, videoUploadsPath } from "./storage";
import { mediaConvertPermissions, mediaConvertRoleArn } from "./videos";
import { hostedUiDomain, userPool, webClient } from "./auth";
import {
  sesConfigurationSetsArn,
  sesIdentitiesArn,
  sesSender,
  siteDomain,
  siteRedirectDomains,
  siteUrl,
} from "./domain";
import { paymentsEnvironment } from "./payments";
import { siteEdge } from "./edge";
import { storeEnvironment } from "./store";
import { klaviyoListId } from "./newsletter";

const secrets = secretAccess(WEB_SECRETS);

// AWS_REGION is reserved by Lambda and provided automatically at runtime.
export const site = new sst.aws.Nextjs("Web", {
  // SST creates the certificate and the DNS records in the wearmonmon.com Route 53 zone.
  // Production also redirects www.wearmonmon.com to the apex (none on other stages).
  domain: { name: siteDomain, redirects: siteRedirectDomains, dns: sst.aws.dns() },
  // CloudFront Functions at the edge: the origin lock, the trusted client IP, nosniff/HSTS on static
  // files, and on staging the team's username and password (infra/edge.ts).
  edge: siteEdge,
  // Production keeps 1 server instance warm. A warm request takes about 60 ms but a cold start takes
  // 2 to 3 seconds, and a quiet store is cold most of the time. SST runs a tiny scheduled job that
  // pings the function every 5 minutes; the ping returns before any page code or database call runs.
  // Cost: pennies a month. Other stages keep none (staging is paused to save money).
  warm: $app.stage === "production" ? 1 : 0,
  server: {
    // sharp (product photos, email images) is NOT installed from here: `install` does nothing for
    // this function, because OpenNext hands SST a finished bundle. open-next.config.ts installs it,
    // for x86_64, which is this function's default architecture. Keep the two in step.
    // Default is 20 s. The Shippo calls abort at 10 s (rates) and 20 s (purchase), so a label
    // purchase always finishes or aborts first (src/lib/shipping/shippo.ts). CloudFront's origin
    // read timeout follows this value. Billed per use only, so a longer limit costs nothing extra.
    timeout: "45 seconds",
  },
  permissions: [
    // Product photo uploads and deletes (src/lib/images/storage.ts), and the Instagram copies (social/*). Deliberately not
    // `link: [imagesBucket]`, which would grant s3:* on the bucket, including changing its policy.
    // DeleteObjects (batch) is authorized per key by s3:DeleteObject.
    { actions: ["s3:PutObject", "s3:DeleteObject"], resources: [imagesWritePath, socialWritePath] },
    // Product videos (src/lib/videos): the browser's original lands in uploads/videos/ (presigned PUT),
    // the server reads it and the cover frame, and deletes them when done. Then the MediaConvert job
    // permissions (infra/videos.ts).
    { actions: ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"], resources: [videoUploadsPath] },
    ...mediaConvertPermissions,
    // Order confirmation and apology emails are sent from the server function. This allows every
    // identity in this account and region, a leftover from the SES sandbox (which also checked the
    // recipient's identity); production access was granted 2026-10-13, so it could be narrowed to
    // the domain identity (security review SEC-7, needs a deploy to verify). The identity's default
    // configuration set is authorized too (infra/domain.ts), or every send is denied.
    { actions: ["ses:SendEmail"], resources: [sesIdentitiesArn, sesConfigurationSetsArn] },
    // Custom password reset (src/lib/auth/password-reset): find the user by email, set the new
    // password and revoke sessions. Limited to this pool.
    {
      actions: [
        "cognito-idp:ListUsers",
        "cognito-idp:AdminSetUserPassword",
        "cognito-idp:AdminUserGlobalSignOut",
      ],
      resources: [userPool.arn],
    },
    // The server reads its secrets from Parameter Store at cold start (src/lib/secrets), only its own.
    secrets.permission,
  ],
  environment: {
    // Selects the key rules in src/lib/env.ts: live Stripe/Shippo keys only in "production"
    // (unless production is on test keys: PAYMENTS_TEST_MODE, infra/payments.ts).
    APP_STAGE: $app.stage,
    ...paymentsEnvironment,
    // STORE_CLOSED=true while production checkout is closed to the public (infra/store.ts).
    ...storeEnvironment,
    // The nine secrets (database, Stripe, Shippo, Klaviyo, password reset, origin lock, admin emails, Instagram)
    // are not variables: this names where the server finds them (infra/parameters.ts).
    ...secrets.environment,
    // Klaviyo keeps the newsletter list (src/lib/newsletter). The list differs per stage (infra/newsletter.ts).
    KLAVIYO_LIST_ID: klaviyoListId,
    IMAGES_BUCKET: imagesBucket.name,
    // Read at BUILD time by the CSP (src/lib/security-headers.ts) to allow the browser's video upload to
    // the bucket's address. (AWS_REGION is reserved by Lambda and not set during the build.)
    IMAGES_BUCKET_REGION: aws.getRegionOutput().region,
    IMAGES_CDN_URL: imagesCdnUrl,
    VIDEO_MEDIACONVERT_ROLE_ARN: mediaConvertRoleArn,
    COGNITO_USER_POOL_ID: userPool.id,
    COGNITO_CLIENT_ID: webClient.id,
    COGNITO_DOMAIN: hostedUiDomain,
    SES_FROM_EMAIL: sesSender,
    // Where contact-form messages are emailed (src/lib/support). Server-only: it is never sent to
    // the browser or shown on the site, so bots can't scrape it. support@ must exist on the domain.
    // Optional: CONTACT_LIMIT_PER_IP / _PER_EMAIL / _GLOBAL ("5/60") tune the rate limits, and
    // TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY turn on the CAPTCHA (docs/CONTACT_FORM.md).
    SUPPORT_INBOX_EMAIL: "support@example.com",
    NEXT_PUBLIC_SITE_URL: siteUrl,
    // Sentry (src/lib/monitoring). One secret feeds both: the server reads SENTRY_DSN at run time, the
    // browser bundle gets NEXT_PUBLIC_SENTRY_DSN at build time. Empty means off. The release is the
    // commit (GITHUB_SHA in the deploy workflow), also read by next.config.ts for the source maps.
    SENTRY_DSN: sentryDsn.value,
    NEXT_PUBLIC_SENTRY_DSN: sentryDsn.value,
    SENTRY_RELEASE: process.env.GITHUB_SHA ?? "",
  },
});
