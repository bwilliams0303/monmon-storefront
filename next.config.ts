import type { NextConfig } from "next";
import { UPLOAD_BODY_LIMIT } from "./src/lib/admin/catalog/upload-limits";
import { securityHeaderRules } from "./src/lib/security-headers";

// Admin photo uploads send one photo per request, downscaled in the browser. Production sits on
// Lambda behind CloudFront, which rejects request bodies over ~6 MB, so both body limits are set
// to fit under that (see upload-limits.ts). Server action requests default to 1 MB and the proxy
// buffers at most 10 MB of a body it sees (it matches every route, for the origin lock). The body
// is rejected at these limits BEFORE the action code runs; the action also checks each file's size
// and type itself. The public contact form (src/lib/support) fits its photos under the same limit.
const nextConfig: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: UPLOAD_BODY_LIMIT },
    proxyClientMaxBodySize: UPLOAD_BODY_LIMIT,
  },
  poweredByHeader: false,
  // Native module: loaded from node_modules at runtime, never bundled (infra/web.ts installs it for Lambda).
  serverExternalPackages: ["sharp"],
  // CSP, HSTS, anti-framing and the rest: see src/lib/security-headers.ts. Read at build time.
  async headers() {
    return securityHeaderRules(process.env);
  },
};

export default nextConfig;
