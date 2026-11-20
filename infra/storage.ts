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
});

// Production only: permanently delete NONCURRENT versions (the old copy after an overwrite, or
// the real object after a delete, which leaves a delete marker) 30 days after they stop being
// current, so the restore window is a month and storage cost does not grow. Once every older
// version of a deleted object is gone, the leftover delete marker is removed too. SST's own
// `lifecycle` option only supports expiring current objects, so this is a separate resource.
if (isProduction) {
  new aws.s3.BucketLifecycleConfiguration("ImagesLifecycle", {
    bucket: imagesBucket.nodes.bucket.bucket,
    rules: [
      {
        id: "expire-noncurrent-versions",
        status: "Enabled",
        // Empty filter = the whole bucket.
        filter: {},
        noncurrentVersionExpiration: { noncurrentDays: 30 },
        expiration: { expiredObjectDeleteMarker: true },
      },
    ],
  });
}

// The only object prefix the app writes to (src/lib/images/storage.ts, imageKey()).
export const imagesWritePath = $interpolate`${imagesBucket.arn}/products/*`;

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
