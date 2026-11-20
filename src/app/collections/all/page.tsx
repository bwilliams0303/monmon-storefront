import type { Metadata } from "next";
import { CatalogListing } from "@/components/catalog/catalog-listing";
import { loadListing } from "@/components/catalog/load-listing";
import { getActiveProducts } from "@/lib/catalog/queries";
import { parseListingSearchParams } from "@/lib/catalog/schemas";
import { SITE_NAME } from "@/lib/site";
import { DEFAULT_SHARE_IMAGES } from "@/lib/share-image";

const TITLE = "Shop all";
const INTRO =
  "Three prints, made to match, baby to adult. Pick a print, then every size your family needs.";
const DESCRIPTION = `Shop everything from ${SITE_NAME}.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/collections/all" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/collections/all", ...DEFAULT_SHARE_IMAGES },
};

export default async function AllProductsPage(props: PageProps<"/collections/all">) {
  const params = parseListingSearchParams(await props.searchParams);
  const { taxonomy, products } = await loadListing(await getActiveProducts());

  return (
    <CatalogListing
      title={TITLE}
      intro={INTRO}
      basePath="/collections/all"
      products={products}
      taxonomy={taxonomy}
      params={params}
      audienceFilter
    />
  );
}
