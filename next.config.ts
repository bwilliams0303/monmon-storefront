import { execFileSync } from "node:child_process";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { UPLOAD_BODY_LIMIT } from "./src/lib/admin/catalog/upload-limits";
import { securityHeaderRules } from "./src/lib/security-headers";

// Admin photo uploads send one photo per request, downscaled in the browser. Production sits on
// Lambda behind CloudFront, which rejects request bodies over ~6 MB, so both body limits are set
// to fit under that (see upload-limits.ts). Server action requests default to 1 MB and the proxy
// buffers at most 10 MB of a body it sees (it matches every route, for the origin lock). The body
// is rejected at these limits BEFORE the action code runs; the action also checks each file's size
// and type itself. The public contact form (src/lib/support) fits its photos under the same limit.
// The build's release name for Sentry: the commit. Deploys run in GitHub Actions (GITHUB_SHA);
// anywhere else the checked-out commit is used, and none at all if that fails. The browser bundle,
// the server bundle and the uploaded source maps all get this same value.
function currentCommit(): string | undefined {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).trim();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : undefined;
  } catch {
    return undefined;
  }
}
const release = process.env.SENTRY_RELEASE || process.env.GITHUB_SHA || currentCommit();

const nextConfig: NextConfig = {
  // Inlined into the browser and server bundles at build time (the browser has no APP_STAGE).
  env: {
    NEXT_PUBLIC_APP_STAGE: process.env.APP_STAGE ?? "development",
    NEXT_PUBLIC_SENTRY_RELEASE: release ?? "",
  },
  experimental: {
    serverActions: { bodySizeLimit: UPLOAD_BODY_LIMIT },
    proxyClientMaxBodySize: UPLOAD_BODY_LIMIT,
  },
  poweredByHeader: false,
  // Native module: loaded from node_modules at runtime, never bundled (infra/web.ts installs it for Lambda).
  serverExternalPackages: ["sharp"],
  // The webpack build loads sharp with a dynamic import() that Next's file tracing does not follow,
  // so the Lambda bundle lacked node_modules/sharp ("Cannot find package 'sharp'", 2026-11-22).
  // Trace it (and its libvips platform packages) explicitly for every route.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/sharp/**/*", "./node_modules/@img/**/*"],
  },
  // CSP, HSTS, anti-framing and the rest: see src/lib/security-headers.ts. Read at build time.
  async headers() {
    return securityHeaderRules(process.env);
  },
};

// Source maps are uploaded only when the deploy provides SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT
// (.github/workflows/deploy.yml). Without them Sentry's build step does nothing at all: no upload, no
// release, no source map generation, no warnings. Uploaded maps are deleted from the build before it
// is published, so they are never served. A failed upload is logged and does not fail the deploy.
const token = process.env.SENTRY_AUTH_TOKEN?.trim();
const uploadSourceMaps = Boolean(token && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: token,
  telemetry: false,
  silent: !uploadSourceMaps,
  release: { name: release, create: uploadSourceMaps },
  sourcemaps: { disable: !uploadSourceMaps, deleteSourcemapsAfterUpload: true },
  errorHandler: (error) => console.warn(`Sentry source map upload failed; the build continues: ${error.message}`),
  // Errors reach Sentry through src/lib/monitoring/vendor.ts only. The SDK's own wrappers around pages
  // and route handlers would report each error a second time.
  buildTimeInstrumentation: false,
  suppressOnRouterTransitionStartWarning: true,
  // Smaller bundles: no SDK debug logging, no Session Replay (it is never added to the client).
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});
