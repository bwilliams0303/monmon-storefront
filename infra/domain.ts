// Web address and email sender per stage.
//
// DNS for wearmonmon.com is a Route 53 public hosted zone in this AWS account. The apex and
// www records still point to a Shopify placeholder page and are not managed here; production's
// domain is a launch-day change (see docs/DEPLOYMENT.md).
export const rootDomain = "wearmonmon.com";

const stageDomains: Record<string, string> = {
  staging: `staging.${rootDomain}`,
};

// Cognito's callback URLs need the site's address before the site exists, so every deployed
// stage must have a known domain.
const domain = stageDomains[$app.stage];
if (!domain) {
  throw new Error(
    `No domain is configured for stage "${$app.stage}". Production's domain is a launch-day ` +
      "change (docs/DEPLOYMENT.md).",
  );
}
export const siteDomain = domain;
export const siteUrl = `https://${siteDomain}`;

// Customer and Cognito emails are sent from this address. The SES domain identity for
// wearmonmon.com is created once per account and region outside SST (docs/DEPLOYMENT.md),
// so removing one stage can never delete the identity another stage sends from.
export const sesSender = `orders@${rootDomain}`;
const sesIdentityPrefix = $interpolate`arn:aws:ses:${aws.getRegionOutput().region}:${
  aws.getCallerIdentityOutput().accountId
}:identity`;
export const sesIdentityArn = $interpolate`${sesIdentityPrefix}/${rootDomain}`;
export const sesIdentitiesArn = $interpolate`${sesIdentityPrefix}/*`;
