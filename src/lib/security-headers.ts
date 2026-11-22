/**
 * Security headers sent with every response (wired up in next.config.ts).
 *
 * next.config.ts reads these at BUILD time, so the origins below come from the build's environment.
 * SST passes the site's `environment` (infra/web.ts) to `next build`, and CI sets placeholders.
 *
 * The CSP allows inline scripts: without a per-request nonce (which would mean running the proxy on
 * every route), Next.js needs 'unsafe-inline' for its hydration scripts. What it still blocks:
 * scripts, styles and fonts from any other site, plugins, <base> tag hijacking, forms posting to
 * other sites, and other sites framing this one.
 */

type Header = { key: string; value: string };

export type SecurityHeaderEnv = {
  /** "development" under `next dev`; React then needs eval and the dev server a websocket. */
  NODE_ENV?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  /** Product photos are served from this CDN (S3 behind CloudFront). */
  IMAGES_CDN_URL?: string;
  /**
   * The admin's browser uploads product videos straight to S3 (connect-src). Deployed stages: the
   * bucket's virtual-hosted address from the bucket name and its region. Local development: the S3
   * emulator's origin. Neither set means no S3 origin is allowed.
   */
  IMAGES_BUCKET?: string;
  IMAGES_BUCKET_REGION?: string;
  AWS_REGION?: string;
  S3_ENDPOINT?: string;
  /** Cognito managed login; the sign-out form redirects there. */
  COGNITO_DOMAIN?: string;
  /** The contact form's optional CAPTCHA: Cloudflare Turnstile is allowed only when BOTH keys are set. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** The Google tag (src/components/google-tag.tsx) loads only on production, so only its CSP allows Google. */
  APP_STAGE?: string;
};

/**
 * What Google Tag Manager and the Google Ads / Analytics tags it loads need (Google's CSP guide for
 * Tag Manager). Allowed only where the tag is rendered: production.
 */
const GOOGLE_TAG = {
  script: [
    "https://*.googletagmanager.com",
    "https://www.googleadservices.com",
    "https://www.google.com",
    "https://googleads.g.doubleclick.net",
    "https://pagead2.googlesyndication.com",
  ],
  img: [
    "https://*.googletagmanager.com",
    "https://*.google-analytics.com",
    "https://*.g.doubleclick.net",
    "https://www.google.com",
    "https://google.com",
    "https://www.googleadservices.com",
    "https://pagead2.googlesyndication.com",
  ],
  connect: [
    "https://*.googletagmanager.com",
    "https://*.google-analytics.com",
    "https://*.analytics.google.com",
    "https://*.g.doubleclick.net",
    "https://www.google.com",
    "https://google.com",
    "https://www.googleadservices.com",
    "https://pagead2.googlesyndication.com",
  ],
  frame: ["https://www.googletagmanager.com", "https://td.doubleclick.net"],
};

/** What the Meta Pixel needs (the Tag Manager container loads it). Production only, like Google's. */
const META_PIXEL = {
  script: ["https://connect.facebook.net"],
  img: ["https://www.facebook.com"],
  connect: ["https://www.facebook.com", "https://connect.facebook.net"],
  frame: ["https://www.facebook.com"],
};

/** Cloudflare Turnstile loads its script from here and renders the challenge in a frame from here. */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/** Stripe hosted Checkout: the checkout form redirects there if it posts before JavaScript loads. */
const STRIPE_CHECKOUT_ORIGIN = "https://checkout.stripe.com";

/** HSTS lifetime: one year. No `preload`, which is hard to undo. */
const HSTS_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/** Where the browser PUTs videos: the emulator locally, otherwise https://<bucket>.s3.<region>.amazonaws.com. */
function s3UploadOrigin(env: SecurityHeaderEnv): string | undefined {
  const emulator = originOf(env.S3_ENDPOINT);
  if (emulator) return emulator;
  const bucket = env.IMAGES_BUCKET?.trim();
  const region = (env.IMAGES_BUCKET_REGION || env.AWS_REGION)?.trim();
  if (!bucket || !region || !/^[a-z0-9.-]+$/.test(bucket) || !/^[a-z0-9-]+$/.test(region)) return undefined;
  return `https://${bucket}.s3.${region}.amazonaws.com`;
}

function isHttpsSite(env: SecurityHeaderEnv): boolean {
  return originOf(env.NEXT_PUBLIC_SITE_URL)?.startsWith("https://") ?? false;
}

export function contentSecurityPolicy(env: SecurityHeaderEnv): string {
  const isDev = env.NODE_ENV === "development";
  const imagesCdn = originOf(env.IMAGES_CDN_URL);
  const cognito = originOf(env.COGNITO_DOMAIN);
  // Same rule as captchaConfig() in src/lib/support/captcha.ts: both keys, otherwise nothing is allowed.
  const turnstile = Boolean(env.TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET_KEY?.trim());

  const trackers = env.APP_STAGE === "production";
  const tracker = (kind: keyof typeof GOOGLE_TAG) => (trackers ? [...GOOGLE_TAG[kind], ...META_PIXEL[kind]] : []);
  const frames = [turnstile && TURNSTILE_ORIGIN, ...tracker("frame")].filter(Boolean);

  const directives: [string, ...(string | undefined | false)[]][] = [
    ["default-src", "'self'"],
    ["script-src", "'self'", "'unsafe-inline'", isDev && "'unsafe-eval'", turnstile && TURNSTILE_ORIGIN, ...tracker("script")],
    ["style-src", "'self'", "'unsafe-inline'"],
    // blob: and data: cover photo previews in the admin and inline SVGs.
    ["img-src", "'self'", "blob:", "data:", imagesCdn, ...tracker("img")],
    // next/font serves the Google fonts from this site.
    ["font-src", "'self'"],
    // The home hero's background video comes from the same CDN as the photos.
    ["media-src", "'self'", imagesCdn],
    ["connect-src", "'self'", s3UploadOrigin(env), isDev && "ws:", ...tracker("connect")],
    ["frame-src", ...(frames.length ? frames : ["'none'"])],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'", STRIPE_CHECKOUT_ORIGIN, cognito],
    ["frame-ancestors", "'none'"],
    // Only on an https site: on http://localhost it would break local images.
    ...(isHttpsSite(env) ? [["upgrade-insecure-requests"] as [string]] : []),
  ];

  return directives
    .map(([name, ...sources]) => [name, ...sources.filter(Boolean)].join(" "))
    .join("; ");
}

/**
 * Paths that get no CSP: the admin's printable label and packing-slip PDFs. A CSP on a PDF response
 * protects nothing (it is not HTML) and can stop the browser's built-in PDF viewer from opening it.
 * They still get every other header below, including the anti-framing ones.
 */
export const CSP_EXCLUDED_PATH_PREFIX = "/admin/orders/print/";

/** Every header except the CSP, for every path. */
export function securityHeaders(env: SecurityHeaderEnv): Header[] {
  const headers: Header[] = [
    // frame-ancestors covers modern browsers; this covers old ones.
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Nothing on the site uses these. Payment is off because Stripe Checkout and its Apple Pay /
    // Google Pay run on stripe.com (a redirect), never on a page of this site.
    {
      key: "Permissions-Policy",
      value:
        "camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), interest-cohort=()",
    },
    // Windows opened from other sites (Stripe and Cognito are full redirects, not popups) get no
    // handle on this one. Links here that open a new tab already use rel="noopener".
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  // Browsers ignore HSTS over http, and sending it from localhost would only cause confusion.
  if (isHttpsSite(env)) {
    headers.push({
      key: "Strict-Transport-Security",
      value: `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`,
    });
  }
  return headers;
}

/** The `headers()` rules for next.config.ts. */
export function securityHeaderRules(env: SecurityHeaderEnv) {
  const excluded = CSP_EXCLUDED_PATH_PREFIX.replace(/^\//, "");
  return [
    { source: "/:path*", headers: securityHeaders(env) },
    {
      source: `/((?!${excluded}).*)`,
      headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy(env) }],
    },
  ];
}
