// Staging is for the development team only, not the public.
//
// Every request to the staging site (pages, assets, images, server actions) must carry the staging
// username and password. The check runs in the CloudFront function in front of the site, so nothing
// reaches Lambda or the database without it. Browsers show a sign-in box once and then remember it.
//
// Two paths skip the check, because their callers can't send a password and are checked another way:
// - /api/webhooks/stripe: Stripe signs every event, and the route rejects a bad signature.
// - /email-images/<n>.jpg and /brand/<name>.png: the product photos and logo that order emails
//   load from the reader's mail client. Both are public on the live site anyway.
//
// The password is the StagingPassword secret, set once by the owner (docs/DEPLOYMENT.md):
//   npx sst secret set StagingPassword <a long random password> --stage staging
// The deploy fails until it is set. Other stages declare no secret and get no check.

/** The username the team types at the staging sign-in box. */
export const STAGING_USERNAME = "monmon";

function viewerRequestInjection(password: $util.Output<string>) {
  const expected = password.apply((value) =>
    JSON.stringify(`Basic ${Buffer.from(`${STAGING_USERNAME}:${value}`).toString("base64")}`),
  );
  return $interpolate`
  const stagingUri = event.request.uri;
  const stagingBypass =
    stagingUri === "/api/webhooks/stripe" ||
    /^\\/email-images\\/[1-9][0-9]{0,9}\\.jpg$/.test(stagingUri) ||
    /^\\/brand\\/[A-Za-z0-9_-]+\\.png$/.test(stagingUri);
  if (!stagingBypass) {
    const stagingAuth = event.request.headers.authorization;
    if (!stagingAuth || stagingAuth.value !== ${expected}) {
      return {
        statusCode: 401,
        statusDescription: "Unauthorized",
        headers: {
          "www-authenticate": { value: 'Basic realm="Mon Mon staging", charset="UTF-8"' },
          "cache-control": { value: "no-store" },
          "x-robots-tag": { value: "noindex, nofollow" },
        },
      };
    }
  }
`;
}

/** The `edge` option for the staging site, or undefined on every other stage. */
export const stagingAccessEdge =
  $app.stage === "staging"
    ? { viewerRequest: { injection: viewerRequestInjection(new sst.Secret("StagingPassword").value) } }
    : undefined;
