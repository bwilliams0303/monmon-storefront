import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompleteTheSet, FitAndFabric } from "@/components/catalog/audience-sections";
import { CatalogListing } from "@/components/catalog/catalog-listing";
import { loadListing } from "@/components/catalog/load-listing";
import { FreeBandanaNote } from "@/components/free-bandana-offer";
import { BANDANA_CUT_SLUG } from "@/lib/cart/free-bandana";
import { getBandanaOptions } from "@/lib/cart/free-bandana-data";
import { metaDescription } from "@/lib/catalog/format";
import { getCollectionBySlug, getCollectionCoverImages, getProductsInCollection } from "@/lib/catalog/queries";
import { parseListingSearchParams, parseSlug } from "@/lib/catalog/schemas";
import { isAudienceSlug } from "@/lib/catalog/audience-content";
import { AUDIENCES } from "@/lib/catalog/shop";
import { SITE_NAME } from "@/lib/site";
import { DEFAULT_SHARE_IMAGES } from "@/lib/share-image";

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
    openGraph: { title: collection.name, description, url, ...DEFAULT_SHARE_IMAGES },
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
  // The free bandana offer is only worth mentioning while a bandana can be had.
  const showOffer = collection.slug === BANDANA_CUT_SLUG && (await getBandanaOptions()).length > 0;

  // "Complete the family set" tiles: each other audience's first product photo.
  const others = audience ? AUDIENCES.flatMap((a) => (a.slug === audience ? [] : (taxonomy.collections.get(a.slug) ?? []))) : [];
  const coverById = await getCollectionCoverImages(others.map((c) => c.id));
  const covers = new Map(others.flatMap((c) => (coverById.has(c.id) ? [[c.slug, coverById.get(c.id)!] as const] : [])));

  return (
    <CatalogListing
      title={collection.name}
      intro={collection.description}
      basePath={`/collections/${collection.slug}`}
      products={products}
      taxonomy={taxonomy}
      params={params}
      note={showOffer ? <FreeBandanaNote tone="dark" /> : undefined}
    >
      {audience ? (
        <>
          <FitAndFabric audience={audience} sizes={[...new Set(products.flatMap((p) => p.sizes))]} />
          <CompleteTheSet audience={audience} available={new Set(taxonomy.collections.keys())} covers={covers} />
        </>
      ) : null}
    </CatalogListing>
  );
}
