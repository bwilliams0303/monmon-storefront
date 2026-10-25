import {
  adminEmails,
  databaseUrl,
  passwordResetSecret,
  shippoApiToken,
  stripeSecretKey,
  stripeWebhookSecret,
} from "./secrets";
import { imagesBucket, imagesCdnUrl, imagesWritePath } from "./storage";
import { hostedUiDomain, userPool, webClient } from "./auth";
import { sesIdentitiesArn, sesSender, siteDomain, siteRedirectDomains, siteUrl } from "./domain";
import { paymentsEnvironment } from "./payments";
import { stagingAccessEdge } from "./staging-access";
import { storeEnvironment } from "./store";

// AWS_REGION is reserved by Lambda and provided automatically at runtime.
export const site = new sst.aws.Nextjs("Web", {
  // SST creates the certificate and the DNS records in the wearmonmon.com Route 53 zone.
  // Production also redirects www.wearmonmon.com to the apex (none on other stages).
  domain: { name: siteDomain, redirects: siteRedirectDomains, dns: sst.aws.dns() },
  // Staging asks for the team's username and password before anything loads (infra/staging-access.ts).
  edge: stagingAccessEdge,
  permissions: [
    // Product photo uploads and deletes (src/lib/images/storage.ts). Deliberately not
    // `link: [imagesBucket]`, which would grant s3:* on the bucket, including changing its policy.
    // DeleteObjects (batch) is authorized per key by s3:DeleteObject.
    { actions: ["s3:PutObject", "s3:DeleteObject"], resources: [imagesWritePath] },
    // Order confirmation and apology emails are sent from the server function.
    // While SES is in its sandbox it also checks the recipient's identity, so allow every
    // identity in this account and region rather than only the sender's.
    { actions: ["ses:SendEmail"], resources: [sesIdentitiesArn] },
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
  ],
  environment: {
    // Selects the key rules in src/lib/env.ts: live Stripe/Shippo keys only in "production"
    // (unless production is on test keys: PAYMENTS_TEST_MODE, infra/payments.ts).
    APP_STAGE: $app.stage,
    ...paymentsEnvironment,
    // STORE_CLOSED=true while production checkout is closed to the public (infra/store.ts).
    ...storeEnvironment,
    DATABASE_URL: databaseUrl.value,
    STRIPE_SECRET_KEY: stripeSecretKey.value,
    STRIPE_WEBHOOK_SECRET: stripeWebhookSecret.value,
    SHIPPO_API_TOKEN: shippoApiToken.value,
    ADMIN_EMAILS: adminEmails.value,
    PASSWORD_RESET_SECRET: passwordResetSecret.value,
    IMAGES_BUCKET: imagesBucket.name,
    IMAGES_CDN_URL: imagesCdnUrl,
    COGNITO_USER_POOL_ID: userPool.id,
    COGNITO_CLIENT_ID: webClient.id,
    COGNITO_DOMAIN: hostedUiDomain,
    SES_FROM_EMAIL: sesSender,
    NEXT_PUBLIC_SITE_URL: siteUrl,
  },
});
