// Product images: private S3 bucket, read publicly only through CloudFront.
// Only the resulting URLs are stored in Postgres.
export const imagesBucket = new sst.aws.Bucket("Images", {
  access: "cloudfront",
});

const imagesCdn = new sst.aws.Router("ImagesCdn", {
  routes: {
    "/*": { bucket: imagesBucket },
  },
});

// TODO: attach a custom domain to the CDN once one is decided.
export const imagesCdnUrl = imagesCdn.url;
