import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

// Uses the runtime NEXT_PUBLIC_SITE_URL, so don't prerender at build time.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/account", "/cart", "/checkout", "/api"],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
