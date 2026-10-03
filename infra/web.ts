import {
  adminEmails,
  databaseUrl,
  shippoApiToken,
  stripeSecretKey,
  stripeWebhookSecret,
} from "./secrets";
import { imagesBucket, imagesCdnUrl } from "./storage";
import { hostedUiDomain, userPool, webClient } from "./auth";

// TODO: set once the domain is decided (no SES identity is created yet).
const sesFromEmail = "TODO-set-sender@example.invalid";
// TODO: set to the real site URL (or custom domain) before the first deploy.
const siteUrl = "https://TODO-set-site-url.example.invalid";

// AWS_REGION is reserved by Lambda and provided automatically at runtime.
export const site = new sst.aws.Nextjs("Web", {
  // The link grants the server function access to the bucket (read/write/list).
  link: [imagesBucket],
  // Order confirmation and apology emails are sent from the server function.
  // TODO: narrow to the verified sender identity's ARN once the sender is decided.
  permissions: [{ actions: ["ses:SendEmail"], resources: ["*"] }],
  environment: {
    DATABASE_URL: databaseUrl.value,
    STRIPE_SECRET_KEY: stripeSecretKey.value,
    STRIPE_WEBHOOK_SECRET: stripeWebhookSecret.value,
    SHIPPO_API_TOKEN: shippoApiToken.value,
    ADMIN_EMAILS: adminEmails.value,
    IMAGES_BUCKET: imagesBucket.name,
    IMAGES_CDN_URL: imagesCdnUrl,
    COGNITO_USER_POOL_ID: userPool.id,
    COGNITO_CLIENT_ID: webClient.id,
    COGNITO_DOMAIN: hostedUiDomain,
    SES_FROM_EMAIL: sesFromEmail,
    NEXT_PUBLIC_SITE_URL: siteUrl,
  },
});
