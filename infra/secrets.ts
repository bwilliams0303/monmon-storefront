// Values are never kept in code. Set them per stage with `sst secret set <Name> <value>`.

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
