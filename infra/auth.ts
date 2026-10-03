// One Cognito user pool for customers and admins; the `admin` group guards /admin.
// Phase 6 extends this file: Google sign-in, email OTP MFA, device memory,
// pre-signup trigger, managed login branding, SES sender.
export const userPool = new sst.aws.CognitoUserPool("Auth", {
  // Email is the username; Cognito verifies it at sign-up.
  usernames: ["email"],
  // Prefix domain for the hosted UI (must not contain "aws", "amazon" or "cognito").
  domain: { prefix: `monmonweb-${$app.stage}` },
});

export const webClient = userPool.addClient("Web", {
  // TODO: replace with the real callback URL(s) once the site URL and the
  // auth route are decided (Phase 6).
  callbackUrls: ["http://localhost:3000"],
});

export const adminGroup = new aws.cognito.UserGroup("AdminGroup", {
  userPoolId: userPool.id,
  name: "admin",
  description: "Store administrators with access to /admin",
});

// Full hosted UI URL, e.g. https://monmonweb-production.auth.us-west-2.amazoncognito.com
export const hostedUiDomain = userPool.domainUrl!;
