import { imagesBucket, imagesWritePath, videoUploadsPath } from "./storage";

// Product videos (docs/PRODUCT_VIDEOS.md). The admin's browser uploads the original straight to
// the images bucket under uploads/videos/; AWS Elemental MediaConvert converts it to a silent,
// web-ready MP4 under products/ plus a cover frame under uploads/videos/.

// The role MediaConvert itself assumes while a job runs: read the originals, write the results.
// Nothing else, and only in the images bucket.
const mediaConvertRole = new aws.iam.Role("VideoConvertRole", {
  assumeRolePolicy: aws.iam.getPolicyDocumentOutput({
    statements: [
      {
        effect: "Allow",
        actions: ["sts:AssumeRole"],
        principals: [{ type: "Service", identifiers: ["mediaconvert.amazonaws.com"] }],
      },
    ],
  }).json,
});

new aws.iam.RolePolicy("VideoConvertRolePolicy", {
  role: mediaConvertRole.id,
  policy: aws.iam.getPolicyDocumentOutput({
    statements: [
      { effect: "Allow", actions: ["s3:GetObject"], resources: [videoUploadsPath] },
      {
        effect: "Allow",
        actions: ["s3:PutObject"],
        resources: [imagesWritePath, videoUploadsPath],
      },
    ],
  }).json,
});

/** Passed to the web function as VIDEO_MEDIACONVERT_ROLE_ARN (an ARN is not a secret). */
export const mediaConvertRoleArn = mediaConvertRole.arn;

/** What the web function needs to start and follow conversion jobs (infra/web.ts). */
export const mediaConvertPermissions = [
  // CreateJob and GetJob don't support narrowing by job id (the id doesn't exist yet when creating).
  { actions: ["mediaconvert:CreateJob", "mediaconvert:GetJob"], resources: ["*"] },
  // The web function may hand MediaConvert this one role, and only to MediaConvert.
  {
    actions: ["iam:PassRole"],
    resources: [mediaConvertRole.arn],
    conditions: [
      { test: "StringEquals", variable: "iam:PassedToService", values: ["mediaconvert.amazonaws.com"] },
    ],
  },
  // Reading an object that doesn't exist is answered "403" instead of "404" without ListBucket, which
  // would make a missing upload look like a permissions failure. Also used to find the cover frame.
  {
    actions: ["s3:ListBucket"],
    resources: [imagesBucket.arn],
    conditions: [{ test: "StringLike", variable: "s3:prefix", values: ["uploads/videos/*"] }],
  },
];
