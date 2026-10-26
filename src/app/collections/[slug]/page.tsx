import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompleteTheSet, FitAndFabric } from "@/components/catalog/audience-sections";
import { CatalogListing } from "@/components/catalog/catalog-listing";
import { loadListing } from "@/components/catalog/load-listing";
import { metaDescription } from "@/lib/catalog/format";
import { getCollectionBySlug, getProductsInCollection } from "@/lib/catalog/queries";
import { parseListingSearchParams, parseSlug } from "@/lib/catalog/schemas";
import { isAudienceSlug } from "@/lib/catalog/audience-content";
import { SITE_NAME } from "@/lib/site";

export async function generateMetadata(
  props: PageProps<"/collections/[slug]">,
): Promise<Metadata> {
  const slug = parseSlug((await props.params).slug);
  const collection = slug ? await getCollectionBySlug(slug) : null;
  if (!collection) return {};

  const description = metaDescription(
    collection.description || `Shop the ${collection.name} collection from ${SITE_NAME}.`,
  );
  const url = `/collections/${collection.slug}`;
  return {
    title: collection.name,
    description,
    alternates: { canonical: url },
    openGraph: { title: collection.name, description, url },
  };
}

export default async function CollectionPage(props: PageProps<"/collections/[slug]">) {
  const slug = parseSlug((await props.params).slug);
  const collection = slug ? await getCollectionBySlug(slug) : null;
  if (!collection) notFound();

  const params = parseListingSearchParams(await props.searchParams);
  const cards = await getProductsInCollection(collection.id);
  const { taxonomy, products } = await loadListing(cards);
  const audience = isAudienceSlug(collection.slug) ? collection.slug : null;

  return (
    <CatalogListing
      title={collection.name}
      intro={collection.description}
      basePath={`/collections/${collection.slug}`}
      products={products}
      taxonomy={taxonomy}
      params={params}
    >
      {audience ? (
        <>
          <FitAndFabric audience={audience} sizes={[...new Set(products.flatMap((p) => p.sizes))]} />
          <CompleteTheSet audience={audience} available={new Set(taxonomy.collections.keys())} />
        </>
      ) : null}
    </CatalogListing>
  );
}
