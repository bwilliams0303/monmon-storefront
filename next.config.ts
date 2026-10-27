import type { NextConfig } from "next";
import { CONTACT_BODY_LIMIT } from "./src/lib/support/constants";
import { securityHeaderRules } from "./src/lib/security-headers";

// Admin photo uploads send one photo per request, downscaled in the browser. Production sits on
// Lambda behind CloudFront, which rejects request bodies over ~6 MB, so both body limits are set
// to fit under that (see upload-limits.ts for the admin photo size). Server action requests default to 1 MB and the proxy
// buffers at most 10 MB of a body it sees (it matches every route, for the origin lock). The body
// is rejected at these limits BEFORE the action code runs; the action also checks each file's size
// and type itself.
//
// The public contact form (src/lib/support) can send up to 3 photos totalling 4.5 MB in one
// request, so the shared limit is raised to CONTACT_BODY_LIMIT (5 MB: the photos plus multipart
// overhead, still under the ~6 MB Lambda ceiling; see support/constants.ts). The limit is global,
// so it also applies to every other server action, but their code checks its own sizes.
const nextConfig: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: CONTACT_BODY_LIMIT },
    proxyClientMaxBodySize: CONTACT_BODY_LIMIT,
  },
  poweredByHeader: false,
  // CSP, HSTS, anti-framing and the rest: see src/lib/security-headers.ts. Read at build time.
  async headers() {
    return securityHeaderRules(process.env);
  },
};

export default nextConfig;
