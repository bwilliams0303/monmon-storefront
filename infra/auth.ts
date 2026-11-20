// One Cognito user pool for customers and admins; the `admin` group guards /admin.
//
// Customers sign in with Google or email + password through Cognito's managed
// login. Email/password users get email one-time-code MFA; Google users skip
// Cognito MFA (Google handles it). Two Lambda triggers merge accounts that
// share a verified email (see src/auth-triggers/link-accounts.ts).
import { sesIdentityArn, sesSender, siteUrl } from "./domain";
import { googleClientId, googleClientSecret } from "./secrets";
import { AUTH_TRIGGER_SECRETS } from "./secret-names";
import { secretAccess } from "./parameters";

// Cognito sends sign-up and MFA emails through SES (required for email MFA), from the
// wearmonmon.com domain identity (see infra/domain.ts).
const sesFromEmail = `MonMon <${sesSender}>`;

const isProduction = $app.stage === "production";

// Cognito only allows http for localhost; add it everywhere except production.
const callbackUrls = [`${siteUrl}/auth/callback`];
const logoutUrls = [`${siteUrl}/`];
if (!isProduction) {
  callbackUrls.push("http://localhost:3000/auth/callback");
  logoutUrls.push("http://localhost:3000/");
}

// --- Pre-signup / post-confirmation triggers (account merging) ---------------
// Each trigger gets its own role limited to this pool. The policy is a separate
// resource so it can reference the pool's ARN (the pool references the function).
function authTrigger(name: string, handler: string) {
  const secrets = secretAccess(AUTH_TRIGGER_SECRETS);
  return new sst.aws.Function(name, {
    handler,
    timeout: "10 seconds",
    // Admin emails are never merged (see link-accounts.ts). They are read from Parameter Store at
    // cold start, not kept in the environment (infra/parameters.ts).
    environment: secrets.environment,
    permissions: [secrets.permission],
  });
}
export const preSignUp = authTrigger(
  "AuthPreSignUp",
  "src/auth-triggers/pre-sign-up.handler",
);
export const postConfirmation = authTrigger(
  "AuthPostConfirmation",
  "src/auth-triggers/post-confirmation.handler",
);

// Cognito feature plan "Essentials" is required for email MFA and managed login.
// MFA is ON (required) for local email/password users: managed login then walks them
// through setting up email OTP. Federated (Google) users are never asked for it.
// Switch to "OPTIONAL" to make it opt-in, but note managed login will not prompt anyone then.
// Admin MFA: admins can only sign in with Google (isAdminSession in src/lib/auth/session.ts
// refuses email/password accounts), and Cognito cannot put MFA on a Google sign-in, so admin
// MFA is 2-step verification on the admins' Google accounts (docs/LAUNCH_CHECKLIST.md).
const mfaConfiguration = "ON";

export const userPool = new sst.aws.CognitoUserPool("Auth", {
  // Email is the username; Cognito verifies it at sign-up.
  usernames: ["email"],
  // Prefix domain for the hosted UI (must not contain "aws", "amazon" or "cognito").
  domain: { prefix: `monmonweb-${$app.stage}` },
  triggers: {
    preSignUp: preSignUp.arn,
    postConfirmation: postConfirmation.arn,
  },
  transform: {
    userPool: {
      userPoolTier: "ESSENTIALS",
      mfaConfiguration,
      // Production's pool holds every real customer account; refuse deletion (console, CLI or
      // `sst remove`) until someone turns this off by hand. Other stages stay deletable so they
      // can be torn down (docs/DEPLOYMENT.md, "Production protections").
      deletionProtection: isProduction ? "ACTIVE" : "INACTIVE",
      // Cognito cannot email a reset code to a user whose MFA is email, so its self-service
      // "Forgot your password?" would dead-end. Turn it off; the site runs its own reset flow
      // (src/lib/auth/password-reset) and sets the password with AdminSetUserPassword.
      accountRecoverySetting: {
        recoveryMechanisms: [{ name: "admin_only", priority: 1 }],
      },
      // Email MFA only works with SES as the sender.
      emailConfiguration: {
        emailSendingAccount: "DEVELOPER",
        sourceArn: sesIdentityArn,
        fromEmailAddress: sesFromEmail,
      },
      emailMfaConfiguration: {
        subject: "Your MonMon sign-in code",
        message: "Your MonMon sign-in code is {####}",
      },
      // Device tracking is on, but managed login never offers to remember a device,
      // so "trusted for 30 days" cannot be achieved with it (see the Phase 6 report).
      // The 30 day refresh token below is what keeps people signed in.
      deviceConfiguration: {
        challengeRequiredOnNewDevice: false,
        deviceOnlyRememberedOnUserPrompt: true,
      },
    },
    // Version 2 = managed login (the branding designer); version 1 is the classic hosted UI.
    domain: { managedLoginVersion: 2 },
  },
});

for (const [name, fn] of [
  ["AuthPreSignUpPolicy", preSignUp],
  ["AuthPostConfirmationPolicy", postConfirmation],
] as const) {
  new aws.iam.RolePolicy(name, {
    role: fn.nodes.role.name,
    policy: userPool.arn.apply((arn) =>
      JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Action: [
              "cognito-idp:ListUsers",
              "cognito-idp:AdminLinkProviderForUser",
              // Only the post-confirmation merge deletes (a Google_ profile that has never
              // been linked, so its identity can be re-linked to the native user).
              ...(fn === postConfirmation
                ? ["cognito-idp:AdminDeleteUser"]
                : []),
            ],
            Resource: arn,
          },
        ],
      }),
    ),
  });
}

// --- Google identity provider -------------------------------------------------
// In Google Cloud Console the OAuth client's authorized redirect URI must be
// `${hostedUiDomain}/oauth2/idpresponse` (the Cognito domain, not the site).
export const googleProvider = userPool.addIdentityProvider("Google", {
  type: "google",
  details: {
    authorize_scopes: "openid email profile",
    client_id: googleClientId.value,
    client_secret: googleClientSecret.value,
  },
  attributes: {
    email: "email",
    email_verified: "email_verified",
    name: "name",
    username: "sub",
  },
});

export const webClient = userPool.addClient("WebClient", {
  providers: ["COGNITO", googleProvider.providerName],
  callbackUrls,
  transform: {
    client: (args) => {
      // Authorization code flow only (PKCE is enforced by the app; the client has no secret).
      args.allowedOauthFlows = ["code"];
      args.allowedOauthScopes = ["openid", "email", "profile"];
      args.logoutUrls = logoutUrls;
      args.preventUserExistenceErrors = "ENABLED";
      args.enableTokenRevocation = true;
      args.accessTokenValidity = 1;
      args.idTokenValidity = 1;
      args.refreshTokenValidity = 30;
      args.tokenValidityUnits = {
        accessToken: "hours",
        idToken: "hours",
        refreshToken: "days",
      };
    },
  },
});

// Managed login (v2) needs a branding record per client; start from Cognito's defaults.
// The pool id is read through the domain URL so the domain (version 2) exists first.
new aws.cognito.ManagedLoginBranding("WebBranding", {
  userPoolId: $resolve([userPool.domainUrl!, userPool.id]).apply(
    ([, id]) => id,
  ),
  clientId: webClient.id,
  useCognitoProvidedValues: true,
});

export const adminGroup = new aws.cognito.UserGroup("AdminGroup", {
  userPoolId: userPool.id,
  name: "admin",
  description: "Store administrators with access to /admin",
});

// Full hosted UI URL, e.g. https://monmonweb-production.auth.us-west-2.amazoncognito.com
export const hostedUiDomain = userPool.domainUrl!;
