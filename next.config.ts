import type { NextConfig } from "next";

// Largest photo an admin may upload is 20 MB (MAX_IMAGE_BYTES in src/lib/images/process.ts).
// Server action requests are capped at 1 MB by default, and the proxy buffers at most 10 MB of a
// request body it sees (it matches /admin), so both limits are raised just above 20 MB (room for
// multipart overhead). The body is rejected at these limits BEFORE the action code runs; the
// action also checks each file's size and type itself.
const UPLOAD_LIMIT = "21mb";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: UPLOAD_LIMIT },
    proxyClientMaxBodySize: UPLOAD_LIMIT,
  },
};

export default nextConfig;
