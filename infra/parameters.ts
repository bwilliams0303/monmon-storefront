import { originVerifySecret } from "./edge";
import {
  adminEmails,
  databaseUrl,
  instagramAccessToken,
  klaviyoPrivateKey,
  passwordResetSecret,
  shippoApiToken,
  stripeSecretKey,
  stripeWebhookSecret,
} from "./secrets";
import type { SecretName } from "./secret-names";

// Each secret is written to an encrypted SSM parameter by the deploy, and the function reads it at
// cold start (src/lib/secrets/load.ts) instead of holding it in its environment variables. Standard
// tier and the default aws/ssm key, so there is no extra cost.
// This file imports edge.ts, which imports only secrets.ts and edge-code.ts, and web.ts, cron.ts and
// auth.ts import this file; nothing imports back, so there is no circular import.
const sources: Record<SecretName, $util.Input<string>> = {
  DATABASE_URL: databaseUrl.value,
  STRIPE_SECRET_KEY: stripeSecretKey.value,
  STRIPE_WEBHOOK_SECRET: stripeWebhookSecret.value,
  SHIPPO_API_TOKEN: shippoApiToken.value,
  KLAVIYO_PRIVATE_KEY: klaviyoPrivateKey.value,
  PASSWORD_RESET_SECRET: passwordResetSecret.value,
  // Requests must carry this in x-monmon-origin-verify, which only CloudFront adds (src/proxy.ts).
  ORIGIN_VERIFY_SECRET: originVerifySecret,
  ADMIN_EMAILS: adminEmails.value,
  INSTAGRAM_ACCESS_TOKEN: instagramAccessToken.value,
};

const path = `/monmonweb/${$app.stage}`;

const parameters = Object.fromEntries(
  (Object.keys(sources) as SecretName[]).map((name) => [
    name,
    new aws.ssm.Parameter(`Secret${name}`, {
      name: `${path}/${name}`,
      type: "SecureString",
      tier: "Standard",
      value: sources[name],
    }),
  ]),
) as Record<SecretName, aws.ssm.Parameter>;

// What a function needs to load its secrets: where to look, which names, and permission to read
// exactly those parameters (never a wildcard path). The permission's resources are the parameters'
// ARN outputs, so each role policy is created after its parameters.
// Unproven until a staging deploy: watch the first deploy for an AccessDenied on a cold start, in case
// a function starts before its policy is attached.
export function secretAccess(names: readonly SecretName[]) {
  return {
    environment: { SECRETS_PATH: path, SECRET_NAMES: names.join(",") },
    permission: {
      actions: ["ssm:GetParameters" as const],
      resources: names.map((name) => parameters[name].arn),
    },
  };
}
