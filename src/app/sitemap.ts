import type { MetadataRoute } from "next";
import { getSitemapEntries } from "@/lib/catalog/queries";
import { siteUrl } from "@/lib/site";

// Reads the database: render per request, never at build time.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const { products, collections } = await getSitemapEntries();

  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/collections/all`, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/details`, changeFrequency: "monthly", priority: 0.5 },
    ...["shipping", "returns", "privacy", "cookies", "terms", "accessibility"].map((slug) => ({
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
