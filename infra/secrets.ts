// Values are never kept in code. Set them per stage with `sst secret set <Name> <value>`.
// The ones a server needs at run time are written to SSM Parameter Store by the deploy and read at
// cold start (infra/parameters.ts), never passed as Lambda environment variables.

export const databaseUrl = new sst.Secret("DatabaseUrl");
export const stripeSecretKey = new sst.Secret("StripeSecretKey");
export const stripeWebhookSecret = new sst.Secret("StripeWebhookSecret");
export const shippoApiToken = new sst.Secret("ShippoApiToken");
// Comma-separated list of admin email addresses.
export const adminEmails = new sst.Secret("AdminEmails");
// Google OAuth client (Google Cloud Console > APIs & Services > Credentials). Used by the Cognito
// "Google" identity provider.
export const googleClientId = new sst.Secret("GoogleClientId");
export const googleClientSecret = new sst.Secret("GoogleClientSecret");
// Random string (32+ characters, `openssl rand -base64 48`) that keys the HMAC of password-reset codes.
export const passwordResetSecret = new sst.Secret("PasswordResetSecret");
// Klaviyo private API key (Klaviyo > Settings > API keys; scopes lists:write, profiles:write,
// subscriptions:write). Required on every stage: `sst deploy` fails until it is set with
// `npx sst secret set KlaviyoPrivateKey <key> --stage <stage>` (docs/KLAVIYO.md).
export const klaviyoPrivateKey = new sst.Secret("KlaviyoPrivateKey");
// Sentry DSN (Sentry > Settings > Projects > the project > Client Keys (DSN)). Optional: the
// placeholder (empty) lets every stage deploy without it, and an empty value turns Sentry off, so
// nothing is sent until `npx sst secret set SentryDsn <dsn> --stage <stage>` is run and the stage is
// deployed again. A DSN is not a password (it ships to browsers), but one secret feeds the server,
// the cron job and the browser bundle.
export const sentryDsn = new sst.Secret("SentryDsn", "");
// Instagram long-lived access token for @wearmonmon (docs/INSTAGRAM.md). Optional: Parameter Store cannot
// hold an empty value, so the placeholder is "not-set" (INSTAGRAM_TOKEN_PLACEHOLDER in
// src/lib/social/instagram-sync.ts), which the code treats as "not connected". Set the real one with
// `npx sst secret set InstagramAccessToken <token> --stage <stage>`; the first sync after a deploy
// adopts it and then renews it by itself.
export const instagramAccessToken = new sst.Secret("InstagramAccessToken", "not-set");
