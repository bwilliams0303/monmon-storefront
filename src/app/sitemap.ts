import type { MetadataRoute } from "next";
import { getSitemapEntries } from "@/lib/catalog/queries";
import { PRELAUNCH_POLICY_PATHS } from "@/lib/prelaunch";
import { siteUrl } from "@/lib/site";
import { isPrelaunch } from "@/lib/stage";

// Reads the database: render per request, never at build time.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();

  // Prelaunch mode: the signup page and the policies only, and no database read.
  if (isPrelaunch()) {
    return [
      { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
      ...PRELAUNCH_POLICY_PATHS.map((path) => ({
        url: `${base}${path}`,
        changeFrequency: "yearly" as const,
        priority: 0.3,
      })),
    ];
  }

  const { products, collections } = await getSitemapEntries();

  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/collections/all`, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/about`, changeFrequency: "monthly", priority: 0.5 },
    ...["shipping", "returns", "privacy", "terms"].map((slug) => ({
      url: `${base}/policies/${slug}`,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
    ...collections.map((c) => ({
      url: `${base}/collections/${c.slug}`,
      lastModified: c.createdAt,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...products.map((p) => ({
      url: `${base}/products/${p.slug}`,
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
