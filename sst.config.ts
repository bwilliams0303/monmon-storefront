/// <reference path="./.sst/platform/config.d.ts" />

export default $config({
  app(input) {
    return {
      name: "monmonweb",
      removal: input?.stage === "production" ? "retain" : "remove",
      protect: input?.stage === "production",
      home: "aws",
      providers: {
        aws: {
          // Placeholder region; confirm before the first deploy.
          region: "us-west-2",
        },
      },
    };
  },
  async run() {
    // infra/web imports secrets, storage and auth, so all of them are registered.
    const storage = await import("./infra/storage");
    const auth = await import("./infra/auth");
    const web = await import("./infra/web");
    await import("./infra/cron");
    // Production error alerts; reads the web and cron functions, so it comes after both.
    await import("./infra/alerts");
    // Nightly database dumps in S3 (staging and production); see docs/RECOVERY.md.
    const backups = await import("./infra/backups");

    return {
      siteUrl: web.site.url,
      imagesBucket: storage.imagesBucket.name,
      imagesCdnUrl: storage.imagesCdnUrl,
      cognitoUserPoolId: auth.userPool.id,
      cognitoClientId: auth.webClient.id,
      cognitoDomain: auth.hostedUiDomain,
      // Copy these two into GitHub repository variables (docs/RECOVERY.md).
      backupBucket: backups.backups?.bucket.name,
      backupRoleArn: backups.backups?.role.arn,
    };
  },
});
