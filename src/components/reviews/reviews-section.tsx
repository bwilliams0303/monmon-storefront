import Link from "next/link";
import {
  formatAverage,
  formatReviewDate,
  reviewCountLabel,
  reviewerName,
} from "@/lib/reviews/format";
import type { OwnReview, PublicReview, ReviewSummary } from "@/lib/reviews/service";
import { ReviewForm } from "./review-form";
import { Stars } from "./stars";

export type ReviewViewer =
  | { kind: "signed-out" }
  | { kind: "not-eligible" }
  | { kind: "eligible"; existing: OwnReview | null };

type Props = {
  productId: number;
  slug: string;
  summary: ReviewSummary;
  reviews: PublicReview[];
  page: number;
  hasMore: boolean;
  viewer: ReviewViewer;
};

const STATUS_NOTES = {
  pending: "Pending approval. Your review will appear on this page once it has been approved.",
  approved: "Approved and showing on this page. Editing it sends it back for approval.",
  rejected: "Rejected, so it is not shown. You can edit it and send it in again.",
} as const;

function pageHref(page: number): string {
  return `?reviews=${page}#reviews`;
}

/** Approved reviews plus the write/edit entry. User text is rendered as plain text. */
export function ReviewsSection({ productId, slug, summary, reviews, page, hasMore, viewer }: Props) {
  // Until a product has an approved review there is no review section at all (owner, 2026-11-23:
  // customers shouldn't see an empty space). A customer who bought it gets one quiet line that
  // opens the form, so reviews can still come in.
  if (summary.count === 0 && reviews.length === 0 && page <= 1) {
    if (viewer.kind !== "eligible") return null;
    return (
      <section id="reviews" aria-label="Your review" className="mt-12 scroll-mt-6 sm:mt-16">
        <details className="text-small" open={viewer.existing !== null}>
          <summary className="link-inline-loose inline-block min-h-6 cursor-pointer text-stone">
            {viewer.existing ? "Edit your review" : "Bought this? Write a review"}
          </summary>
          {/* The order page links to #write-review; a link to something inside a closed <details> opens it. */}
          <div id="write-review" className="mt-4 max-w-2xl scroll-mt-6">
            {viewer.existing ? (
              <p className="mb-2 text-small text-stone">{STATUS_NOTES[viewer.existing.status]}</p>
            ) : null}
            <ReviewForm productId={productId} existing={viewer.existing} />
          </div>
        </details>
      </section>
    );
  }
  return (
    <section
      id="reviews"
      aria-labelledby="reviews-heading"
      className="mt-16 scroll-mt-6 border-t border-olive pt-12 sm:mt-24 sm:pt-16"
    >
      <div className="grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16">
        <div>
          <h2 id="reviews-heading" className="heading-serif text-[36px] leading-none sm:text-[52px]">
            Reviews
          </h2>
          {summary.count > 0 ? (
            <p className="mt-3 flex items-center gap-2 text-stone">
              <Stars rating={summary.average} className="text-xl" />
              <span>
                {formatAverage(summary.average)} out of 5, {reviewCountLabel(summary.count)}
              </span>
            </p>
          ) : (
            <p className="mt-3 text-stone">No reviews yet.</p>
          )}
        </div>

        <div>
          {reviews.length > 0 ? (
            <ul className="divide-y divide-line border-y border-line">
              {reviews.map((review) => (
                <li key={review.id} className="py-6">
                  <Stars rating={review.rating} className="text-lg" />
                  {review.title ? (
                    <h3 className="mt-2 heading-serif text-h4">{review.title}</h3>
                  ) : null}
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-stone">
                    <span>
                      {reviewerName(review.customerName)} &middot; {formatReviewDate(review.createdAt)}
                    </span>
                    <span className="tag">Verified purchase</span>
                  </p>
                  <p className="mt-3 whitespace-pre-line break-words text-moss">{review.body}</p>
                </li>
              ))}
            </ul>
          ) : page > 1 ? (
            <p className="text-stone">There are no more reviews.</p>
          ) : null}

          {page > 1 || hasMore ? (
            <nav aria-label="Review pages" className="mt-4 flex gap-6 text-small">
              {page > 1 ? (
                <Link href={pageHref(page - 1)} scroll={false} className="link-inline-loose">
                  Newer reviews
                </Link>
              ) : null}
              {hasMore ? (
                <Link href={pageHref(page + 1)} scroll={false} className="link-inline-loose">
                  Show more reviews
                </Link>
              ) : null}
            </nav>
          ) : null}

          <div id="write-review" className="mt-10 scroll-mt-6">
            {viewer.kind === "signed-out" ? (
              <p className="text-stone">
                Bought this?{" "}
                <a
                  href={`/auth/login?returnTo=${encodeURIComponent(`/products/${slug}`)}`}
                  className="link-inline-loose"
                >
                  Sign in to review
                </a>
                .
              </p>
            ) : viewer.kind === "not-eligible" ? (
              <p className="text-small text-stone">
                Only customers who bought this product can review it.
              </p>
            ) : (
              <>
                <h3 className="heading-serif text-h4">
                  {viewer.existing ? "Edit your review" : "Write a review"}
                </h3>
                {viewer.existing ? (
                  <p className="mt-2 text-small text-stone">{STATUS_NOTES[viewer.existing.status]}</p>
                ) : null}
                <ReviewForm productId={productId} existing={viewer.existing} />
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
