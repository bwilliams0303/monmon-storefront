import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductPurchase } from "@/components/product-purchase";
import { RatingSummary } from "@/components/reviews/rating-summary";
import { ReviewsSection, type ReviewViewer } from "@/components/reviews/reviews-section";
import { metaDescription, priceLabel } from "@/lib/catalog/format";
import { buildProductJsonLd, serializeJsonLd } from "@/lib/catalog/jsonld";
import { getProductBySlug } from "@/lib/catalog/queries";
import { parseProductSearchParams, parseSlug } from "@/lib/catalog/schemas";
import { resolveSelection } from "@/lib/catalog/selection";
import { authConfig } from "@/lib/auth/config";
import { upsertCustomer } from "@/lib/auth/customer";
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

/** What the review area shows this visitor. Eligibility is re-checked on the server when they submit. */
async function loadViewer(
  session: Awaited<ReturnType<typeof getSession>>,
  productId: number,
): Promise<ReviewViewer> {
  if (!session) return { kind: "signed-out" };
  const db = getDb();
  const customer = await upsertCustomer(db, session, authConfig().adminEmails);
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
  const [summary, listed, newest, viewer] = await Promise.all([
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
        afterPrice={<RatingSummary summary={summary} />}
      />
      {product.description ? (
        <section aria-labelledby="description-heading" className="mt-12 max-w-2xl border-t border-line pt-12">
          <h2
            id="description-heading"
            className="heading-serif text-2xl"
          >
            Description
          </h2>
          <p className="mt-4 whitespace-pre-line text-base leading-6 text-ink-900">
            {product.description}
          </p>
        </section>
      ) : null}
      <ReviewsSection
        productId={product.id}
        slug={product.slug}
        summary={summary}
        reviews={listed.items}
        page={reviewsPage}
        hasMore={listed.hasMore}
        viewer={viewer}
      />
    </>
  );
}
