import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";
import { isIndexable } from "@/lib/stage";

// Uses the runtime NEXT_PUBLIC_SITE_URL, so don't prerender at build time.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  // Staging (a public URL) and local development stay out of search engines.
  if (!isIndexable()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/account", "/cart", "/checkout", "/api", "/health"],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
