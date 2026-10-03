import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductGrid } from "@/components/product-grid";
import { metaDescription } from "@/lib/catalog/format";
import { getCollectionBySlug, getProductsInCollection } from "@/lib/catalog/queries";
import { parseSlug } from "@/lib/catalog/schemas";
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

  const products = await getProductsInCollection(collection.id);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
        {collection.name}
      </h1>
      {collection.description ? (
        <p className="mt-2 max-w-2xl text-neutral-700">{collection.description}</p>
      ) : null}
      <div className="mt-6">
        <ProductGrid products={products} />
      </div>
    </>
  );
}
