import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { ProductPurchase } from "@/components/product-purchase";
import { Accordion } from "@/components/product/accordion";
import { Assurances } from "@/components/product/assurances";
import { FamilySet } from "@/components/product/family-set";
import { FreeBandanaLine } from "@/components/free-bandana-offer";
import { RatingSummary } from "@/components/reviews/rating-summary";
import { ReviewsSection, type ReviewViewer } from "@/components/reviews/reviews-section";
import { metaDescription, priceLabel } from "@/lib/catalog/format";
import { buildProductJsonLd, serializeJsonLd } from "@/lib/catalog/jsonld";
import {
  getProductBySlug,
  getProductCollectionSlugs,
  getProductsInCollection,
  getShopTaxonomy,
} from "@/lib/catalog/queries";
import { parseProductSearchParams, parseSlug } from "@/lib/catalog/schemas";
import { resolveSelection } from "@/lib/catalog/selection";
import { AUDIENCES } from "@/lib/catalog/shop";
import { sizeChartFor } from "@/lib/catalog/size-charts";
import { getBandanaOptions, getProductRoles } from "@/lib/cart/free-bandana-data";
import { authConfig } from "@/lib/auth/config";
import { upsertRequestCustomer } from "@/lib/auth/request-customer";
import { getSession } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { reviewerName } from "@/lib/reviews/format";
import { parseReviewsPage } from "@/lib/reviews/schemas";
import {
  findQualifyingOrderId,
  getCustomerReview,
  getReviewSummary,
  listApprovedReviews,
} from "@/lib/reviews/service";
import { absoluteUrl, siteUrl } from "@/lib/site";
import { shareImages } from "@/lib/share-image";

// Memoised per request: generateMetadata and the page both call it, so the product loads once.
const loadProduct = cache(async (rawSlug: string) => {
  const slug = parseSlug(rawSlug);
  return slug ? getProductBySlug(slug) : null;
});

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
      ...shareImages(
        image
          ? [
              {
                url: absoluteUrl(image.url1600),
                width: image.width,
                height: image.height,
                alt: image.alt || product.name,
              },
            ]
          : undefined,
      ),
    },
  };
}

/** Where the product sits in the shop: its audience (for the breadcrumb) and print (for the set). */
async function loadPlacement(productId: number) {
  const taxonomy = await getShopTaxonomy();
  const audienceSlug = taxonomy.productAudiences.get(productId)?.[0];
  const audience = AUDIENCES.find((a) => a.slug === audienceSlug) ?? null;

  const printSlug = taxonomy.productPrints.get(productId)?.[0];
  const print = printSlug ? taxonomy.collections.get(printSlug) : undefined;
  const others = print
    ? (await getProductsInCollection(print.id)).filter((p) => p.id !== productId)
    : [];
  return { audience, print: print ?? null, others };
}

/** What the review area shows this visitor. Eligibility is re-checked on the server when they submit. */
async function loadViewer(
  session: Awaited<ReturnType<typeof getSession>>,
  productId: number,
): Promise<ReviewViewer> {
  if (!session) return { kind: "signed-out" };
  const db = getDb();
  const customer = await upsertRequestCustomer(db, session, authConfig().adminEmails);
  if ((await findQualifyingOrderId(db, customer.id, productId)) === null) {
    return { kind: "not-eligible" };
  }
  return { kind: "eligible", existing: await getCustomerReview(db, customer.id, productId) };
}

export default async function ProductPage(props: PageProps<"/products/[slug]">) {
  const product = await loadProduct((await props.params).slug);
  if (!product) notFound();

  const search = parseProductSearchParams(await props.searchParams);
  const selection = resolveSelection(product.variants, search);

  const db = getDb();
  const reviewsPage = parseReviewsPage((await props.searchParams).reviews);
  const session = await getSession();
  const [placement, collectionSlugs, summary, listed, newest, viewer] = await Promise.all([
    loadPlacement(product.id),
    getProductCollectionSlugs(product.id),
    getReviewSummary(db, product.id),
    listApprovedReviews(db, product.id, { page: reviewsPage }),
    // The JSON-LD always describes the newest reviews, whatever page is shown.
    listApprovedReviews(db, product.id, { pageSize: 5 }),
    loadViewer(session, product.id),
  ]);

  const jsonLd = buildProductJsonLd({
    name: product.name,
    description: product.description,
    url: `${siteUrl()}/products/${product.slug}`,
    images: product.images.map((image) => absoluteUrl(image.url1600)),
    variants: product.variants,
    reviews: {
      ...summary,
      items: newest.items.map((r) => ({
        author: reviewerName(r.customerName),
        rating: r.rating,
        title: r.title,
        body: r.body,
        createdAt: r.createdAt,
      })),
    },
  });

  // The offer line sits on set pages only, and only while a bandana can be had (see FREE_BANDANA_COPY).
  const offersFreeBandana =
    (await getProductRoles([product.id], db)).get(product.id) === "set" && (await getBandanaOptions(db)).length > 0;

  const { audience, print, others } = placement;
  const sizeChart = sizeChartFor(collectionSlugs, product.slug);

  return (
    <div className="container-page py-10 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <Breadcrumbs
        items={[
          { href: "/", label: "Home" },
          ...(audience ? [{ href: `/collections/${audience.slug}`, label: audience.label }] : []),
          { label: product.name },
        ]}
      />
      <div className="mt-6 sm:mt-8">
        <ProductPurchase
          name={product.name}
          variants={product.variants}
          images={product.images}
          initialColor={selection.color}
          initialSize={selection.size}
          eyebrow={print?.name}
          sizeChart={sizeChart}
          afterPrice={<RatingSummary summary={summary} />}
        >
          {offersFreeBandana ? <FreeBandanaLine /> : null}
          <Assurances />
          <FamilySet products={others} />
          <div className="mt-8 border-t border-olive">
            {product.description ? (
              <Accordion title="Description" defaultOpen>
                <p className="whitespace-pre-line">{product.description}</p>
              </Accordion>
            ) : null}
            <Accordion title="Shipping & returns">
              <p>
                Orders ship within the US. Not the right size? Exchange it for store credit.
              </p>
              <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-small">
                <Link href="/policies/shipping" className="link-caps">
                  Shipping policy
                </Link>
                <Link href="/policies/returns" className="link-caps">
                  Returns policy
                </Link>
              </p>
            </Accordion>
          </div>
        </ProductPurchase>
      </div>

      <ReviewsSection
        productId={product.id}
        slug={product.slug}
        summary={summary}
        reviews={listed.items}
        page={reviewsPage}
        hasMore={listed.hasMore}
        viewer={viewer}
      />
    </div>
  );
}
