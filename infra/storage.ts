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
});

// The only object prefix the app writes to (src/lib/images/storage.ts, imageKey()).
export const imagesWritePath = $interpolate`${imagesBucket.arn}/products/*`;

const imagesCdn = new sst.aws.Router("ImagesCdn", {
  routes: {
    "/*": { bucket: imagesBucket },
  },
});

// TODO: attach a custom domain to the CDN once one is decided.
export const imagesCdnUrl = imagesCdn.url;
