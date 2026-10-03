import type { NextConfig } from "next";
import { UPLOAD_BODY_LIMIT } from "./src/lib/admin/catalog/upload-limits";

// Admin photo uploads send one photo per request, downscaled in the browser. Production sits on
// Lambda behind CloudFront, which rejects request bodies over ~6 MB, so both body limits are set
// to fit under that (see upload-limits.ts). Server action requests default to 1 MB and the proxy
// buffers at most 10 MB of a body it sees (it matches /admin). The body is rejected at these
// limits BEFORE the action code runs; the action also checks each file's size and type itself.
const nextConfig: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: UPLOAD_BODY_LIMIT },
    proxyClientMaxBodySize: UPLOAD_BODY_LIMIT,
  },
};

export default nextConfig;
