import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductPurchase } from "@/components/product-purchase";
import { metaDescription, priceLabel } from "@/lib/catalog/format";
import { buildProductJsonLd, serializeJsonLd } from "@/lib/catalog/jsonld";
import { getProductBySlug } from "@/lib/catalog/queries";
import { parseProductSearchParams, parseSlug } from "@/lib/catalog/schemas";
import { resolveSelection } from "@/lib/catalog/selection";
import { absoluteUrl, siteUrl } from "@/lib/site";

async function loadProduct(rawSlug: string) {
  const slug = parseSlug(rawSlug);
  return slug ? getProductBySlug(slug) : null;
}

export async function generateMetadata(
  props: PageProps<"/products/[slug]">,
): Promise<Metadata> {
  const product = await loadProduct((await props.params).slug);
  if (!product) return {};

  const price = priceLabel(product.variants.map((v) => v.priceCents));
  const description = metaDescription(
    product.description || `${product.name}${price ? `, ${price}` : ""}.`,
  );
  const url = `/products/${product.slug}`;
  const image = product.images[0];
  return {
    title: product.name,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: product.name,
      description,
      url,
      images: image
        ? [
            {
              url: absoluteUrl(image.url1600),
              width: image.width,
              height: image.height,
              alt: image.alt || product.name,
            },
          ]
        : undefined,
    },
  };
}

export default async function ProductPage(props: PageProps<"/products/[slug]">) {
  const product = await loadProduct((await props.params).slug);
  if (!product) notFound();

  const search = parseProductSearchParams(await props.searchParams);
  const selection = resolveSelection(product.variants, search);

  const jsonLd = buildProductJsonLd({
    name: product.name,
    description: product.description,
    url: `${siteUrl()}/products/${product.slug}`,
    images: product.images.map((image) => absoluteUrl(image.url1600)),
    variants: product.variants,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <ProductPurchase
        name={product.name}
        variants={product.variants}
        images={product.images}
        initialColor={selection.color}
        initialSize={selection.size}
      />
      {product.description ? (
        <section aria-labelledby="description-heading" className="mt-12 max-w-2xl">
          <h2
            id="description-heading"
            className="text-lg font-semibold text-neutral-900"
          >
            Description
          </h2>
          <p className="mt-2 whitespace-pre-line text-neutral-700">
            {product.description}
          </p>
        </section>
      ) : null}
    </>
  );
}
