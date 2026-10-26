// Nightly offsite database backups. Staging and production only: other stages create nothing here.
//
// The Backup workflow (.github/workflows/backup.yml) runs `pg_dump` against each Neon branch and
// uploads the dump here, to s3://<this stage's bucket>/<stage>/db-<timestamp>.dump. Restoring is
// done by a person with their own AWS SSO credentials (docs/RECOVERY.md), never by the workflow.
//
// Who can do what:
// - GitHub Actions, only on the `main` branch of this repository: s3:PutObject under <stage>/. It
//   cannot read, list or delete anything, so a leaked workflow token cannot read or wipe backups.
// - Nobody else gets access from here. The bucket is private, encrypted (SSE-S3), versioned and
//   HTTPS-only.
//
// Cost: a few MB per dump kept for 35 days is well under $0.01 a month.
const stage = $app.stage;
const enabled = stage === "staging" || stage === "production";

// Dumps are kept for 35 days, then deleted. Overwritten or deleted versions go 7 days later.
const keepDays = 35;
const keepNoncurrentDays = 7;

// GitHub's OIDC provider already exists in the account (docs/DEPLOYMENT.md, step 1), created by
// hand and shared with the deploy roles, so it is referenced by ARN rather than created again.
const oidcProviderArn = $interpolate`arn:aws:iam::${
  aws.getCallerIdentityOutput().accountId
}:oidc-provider/token.actions.githubusercontent.com`;

// This repository uses GitHub's immutable subject claims (owner and repository ids in the
// subject), the same form the deploy roles trust (docs/DEPLOYMENT.md, step 2). Scheduled
// workflows always run on the default branch, `main`.
const trustedSubject =
  "repo:bwilliams0303@70551937/MonMonWeb@1403465384:ref:refs/heads/main";

function createBackups() {
  const bucket = new sst.aws.Bucket("Backups", {
    // Deny every request that isn't over HTTPS (SST's default, kept explicit on purpose).
    enforceHttps: true,
    // Keeps the previous copy if a dump is overwritten or deleted by mistake.
    versioning: true,
    // SST also adds a public access block (all four settings on) to every non-public bucket.
  });

  // Encryption at rest, with S3-managed keys (free). S3 does this by default now; it is written
  // down so a console change can't quietly turn it off without showing up in the next deploy.
  new aws.s3.BucketServerSideEncryptionConfiguration("BackupsEncryption", {
    bucket: bucket.nodes.bucket.bucket,
    rules: [
      { applyServerSideEncryptionByDefault: { sseAlgorithm: "AES256" } },
    ],
  });

  new aws.s3.BucketLifecycleConfiguration("BackupsLifecycle", {
    bucket: bucket.nodes.bucket.bucket,
    rules: [
      {
        id: "expire-old-dumps",
        status: "Enabled",
        // Empty filter = the whole bucket.
        filter: {},
        expiration: { days: keepDays },
        noncurrentVersionExpiration: { noncurrentDays: keepNoncurrentDays },
        abortIncompleteMultipartUpload: { daysAfterInitiation: 7 },
      },
      {
        // Once the older versions are gone, remove the leftover delete marker too.
        id: "remove-delete-markers",
        status: "Enabled",
        filter: {},
        expiration: { expiredObjectDeleteMarker: true },
      },
    ],
  });

  const role = new aws.iam.Role("BackupsRole", {
    name: `monmonweb-backup-${stage}`,
    description: `GitHub Actions (main branch) uploads ${stage} database dumps. Write only.`,
    assumeRolePolicy: oidcProviderArn.apply((federated) =>
      JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Federated: federated },
            Action: "sts:AssumeRoleWithWebIdentity",
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": trustedSubject,
              },
            },
          },
        ],
      }),
    ),
  });

  new aws.iam.RolePolicy("BackupsRolePolicy", {
    role: role.name,
    policy: $interpolate`${bucket.arn}/${stage}/*`.apply((resource) =>
      JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          // Upload only. No read, list or delete.
          { Effect: "Allow", Action: "s3:PutObject", Resource: resource },
        ],
      }),
    ),
  });

  return { bucket, role };
}

export const backups = enabled ? createBackups() : undefined;
