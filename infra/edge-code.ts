// The JavaScript that runs in CloudFront Functions in front of the site (infra/edge.ts wires it up).
// Kept free of SST globals so a unit test can run the generated code (infra/edge-code.test.ts).

/** Set by the viewer-request function to a secret only CloudFront knows; src/proxy.ts checks it. */
export const ORIGIN_VERIFY_HEADER = "x-monmon-origin-verify";
/** Set by the viewer-request function to the address CloudFront saw the connection from. */
export const CLIENT_IP_HEADER = "x-monmon-client-ip";

/** Same value as src/lib/security-headers.ts (a test keeps them equal). */
export const HSTS_VALUE = "max-age=31536000; includeSubDomains";

/**
 * Body of the viewer-request function (SST puts it first inside `handler(event)`).
 * 1. Staging only: ask for the team's username and password (`stagingAuthorization` is the exact
 *    `Authorization` header value to accept). Two paths skip it, see infra/edge.ts.
 * 2. Every stage: overwrite the two headers above, whatever the viewer sent. Whoever calls the
 *    server's Lambda function URL directly never passes through here, so cannot supply the secret.
 */
export function viewerRequestCode(options: { originVerify: string; stagingAuthorization?: string }): string {
  const stagingCheck = options.stagingAuthorization
    ? `
  const stagingUri = event.request.uri;
  const stagingBypass =
    stagingUri === "/api/webhooks/stripe" ||
    /^\\/email-images\\/[1-9][0-9]{0,9}\\.jpg$/.test(stagingUri) ||
    /^\\/brand\\/[A-Za-z0-9_-]+\\.png$/.test(stagingUri);
  if (!stagingBypass) {
    const stagingAuth = event.request.headers.authorization;
    if (!stagingAuth || stagingAuth.value !== ${JSON.stringify(options.stagingAuthorization)}) {
      return {
        statusCode: 401,
        statusDescription: "Unauthorized",
        headers: {
          "www-authenticate": { value: 'Basic realm="Mon Mon staging", charset="UTF-8"' },
          "cache-control": { value: "no-store" },
          "x-robots-tag": { value: "noindex, nofollow" },
          // A response made here skips the viewer-response function, so add these two directly.
          "x-content-type-options": { value: "nosniff" },
          "strict-transport-security": { value: ${JSON.stringify(HSTS_VALUE)} },
        },
      };
    }
  }
`
    : "";
  return `${stagingCheck}
  event.request.headers[${JSON.stringify(ORIGIN_VERIFY_HEADER)}] = { value: ${JSON.stringify(options.originVerify)} };
  event.request.headers[${JSON.stringify(CLIENT_IP_HEADER)}] = { value: event.viewer.ip };
`;
}

/**
 * Body of the viewer-response function. Pages come from the Lambda with these headers already
 * (src/lib/security-headers.ts), but files served straight from S3 (/_next/static/*) do not.
 * Only fills in what is missing.
 */
export function viewerResponseCode(): string {
  return `
  const responseHeaders = event.response.headers;
  if (!responseHeaders["x-content-type-options"]) {
    responseHeaders["x-content-type-options"] = { value: "nosniff" };
  }
  if (!responseHeaders["strict-transport-security"]) {
    responseHeaders["strict-transport-security"] = { value: ${JSON.stringify(HSTS_VALUE)} };
  }
`;
}
