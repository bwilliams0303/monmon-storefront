// Web address and email sender per stage.
//
// DNS for wearmonmon.com is a Route 53 public hosted zone in this AWS account. Production serves
// the apex and redirects www to it. Until the first production deploy, the apex A record and the
// www CNAME still point to a Shopify placeholder page: delete both first, or SST cannot create
// its own (docs/DEPLOYMENT.md). Production's checkout is closed to the public until
// `productionCheckoutOpen` is true (infra/store.ts).
export const rootDomain = "wearmonmon.com";

const stageDomains: Record<string, string> = {
  staging: `staging.${rootDomain}`,
  production: rootDomain,
};

// Cognito's callback URLs need the site's address before the site exists, so every deployed
// stage must have a known domain.
const domain = stageDomains[$app.stage];
if (!domain) {
  throw new Error(
    `No domain is configured for stage "${$app.stage}". Add it to stageDomains in ` +
      "infra/domain.ts (docs/DEPLOYMENT.md).",
  );
}
export const siteDomain = domain;
export const siteUrl = `https://${siteDomain}`;

// Visitors to these hosts are redirected to siteDomain. Production only: www.wearmonmon.com.
export const siteRedirectDomains = $app.stage === "production" ? [`www.${rootDomain}`] : [];

// Customer and Cognito emails are sent from this address. The SES domain identity for
// wearmonmon.com is created once per account and region outside SST (docs/DEPLOYMENT.md),
// so removing one stage can never delete the identity another stage sends from.
export const sesSender = `orders@${rootDomain}`;
const sesArnPrefix = $interpolate`arn:aws:ses:${aws.getRegionOutput().region}:${
  aws.getCallerIdentityOutput().accountId
}`;
const sesIdentityPrefix = $interpolate`${sesArnPrefix}:identity`;
export const sesIdentityArn = $interpolate`${sesIdentityPrefix}/${rootDomain}`;
export const sesIdentitiesArn = $interpolate`${sesIdentityPrefix}/*`;
// The wearmonmon.com identity has a default configuration set (made by the SES console's setup
// wizard; it turns on reputation metrics). SES then also authorizes ses:SendEmail against that
// configuration set, so every send fails with AccessDenied unless the sender may use it too.
export const sesConfigurationSetsArn = $interpolate`${sesArnPrefix}:configuration-set/*`;
