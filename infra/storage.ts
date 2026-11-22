import { siteUrl } from "./domain";

const isProduction = $app.stage === "production";

// Product images: private S3 bucket, read publicly only through CloudFront.
// Only the resulting URLs are stored in Postgres.
//
// Who can do what:
// - Anyone: read single objects (GetObject) through the CDN. No listing, no direct S3 access.
// - The site's server function: write and delete objects under products/ (see web.ts).
// - Nothing else. The public access block stops public ACLs or policies from being added later.
export const imagesBucket = new sst.aws.Bucket("Images", {
  access: "cloudfront",
  // Deny every request that isn't over HTTPS (SST's default, kept explicit on purpose).
  enforceHttps: true,
  // Production keeps old versions, so a deleted or overwritten photo can be restored for 30 days
  // (see the lifecycle rule below). Other stages stay unversioned.
  versioning: isProduction,
  // The admin's browser uploads product videos straight to the bucket with a presigned PUT (see
  // infra/videos.ts). SST's default allows every origin; this allows only the site itself, only
  // PUT, only the one header the upload sends.
  cors: {
    allowOrigins: [siteUrl],
    allowMethods: ["PUT"],
    allowHeaders: ["content-type"],
    maxAge: "1 hour",
  },
});

// A bucket can have only ONE lifecycle configuration, so every rule lives in this one resource.
// SST's own `lifecycle` option only supports expiring current objects, so this is a separate resource.
//
// - Every stage: anything under uploads/ is temporary (a video's original and cover frame while it
//   is converted; infra/videos.ts) and is deleted a day after it is written, so an abandoned upload
//   costs nothing. Half-finished multipart uploads are cleaned up the same way.
// - Production only: permanently delete NONCURRENT versions (the old copy after an overwrite, or
//   the real object after a delete, which leaves a delete marker) 30 days after they stop being
//   current, so the restore window is a month and storage cost does not grow. Once every older
//   version of a deleted object is gone, the leftover delete marker is removed too.
new aws.s3.BucketLifecycleConfiguration("ImagesLifecycle", {
  bucket: imagesBucket.nodes.bucket.bucket,
  rules: [
    {
      id: "expire-temporary-uploads",
      status: "Enabled",
      filter: { prefix: "uploads/" },
      expiration: { days: 1 },
      abortIncompleteMultipartUpload: { daysAfterInitiation: 1 },
    },
    ...(isProduction
      ? [
          {
            id: "expire-noncurrent-versions",
            status: "Enabled",
            // Empty filter = the whole bucket.
            filter: {},
            noncurrentVersionExpiration: { noncurrentDays: 30 },
            expiration: { expiredObjectDeleteMarker: true },
          },
        ]
      : []),
  ],
});

// The only object prefix the app writes to (src/lib/images/storage.ts, imageKey()).
export const imagesWritePath = $interpolate`${imagesBucket.arn}/products/*`;

// Product videos: the browser's original upload, and the cover frame MediaConvert writes (infra/videos.ts).
export const videoUploadsPath = $interpolate`${imagesBucket.arn}/uploads/videos/*`;

// Instagram copies (src/lib/social/storage.ts): written by the daily InstagramSync function and by the
// admin's "Refresh now" on the web server. Each gets exactly this prefix for that work.
export const socialWritePath = $interpolate`${imagesBucket.arn}/social/*`;

const imagesCdn = new sst.aws.Router("ImagesCdn", {
  routes: {
    "/*": { bucket: imagesBucket },
  },
});

// TODO: attach a custom domain to the CDN once one is decided.
export const imagesCdnUrl = imagesCdn.url;
