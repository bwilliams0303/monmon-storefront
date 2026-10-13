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

const linkClass =
  "text-sage-700 underline hover:text-ink-900";

function pageHref(page: number): string {
  return `?reviews=${page}#reviews`;
}

/** Approved reviews plus the write/edit entry. User text is rendered as plain text. */
export function ReviewsSection({ productId, slug, summary, reviews, page, hasMore, viewer }: Props) {
  return (
    <section id="reviews" aria-labelledby="reviews-heading" className="mt-12 max-w-2xl scroll-mt-6 border-t border-line pt-12">
      <h2 id="reviews-heading" className="heading-serif text-2xl">
        Reviews
      </h2>

      {summary.count > 0 ? (
        <p className="mt-2 flex items-center gap-2 text-ink-600">
          <Stars rating={summary.average} className="text-xl" />
          <span>
            {formatAverage(summary.average)} out of 5, {reviewCountLabel(summary.count)}
          </span>
        </p>
      ) : (
        <p className="mt-2 text-ink-600">No reviews yet.</p>
      )}

      {reviews.length > 0 ? (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {reviews.map((review) => (
            <li key={review.id} className="py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Stars rating={review.rating} className="text-lg" />
                {review.title ? (
                  <h3 className="font-semibold text-ink-900">{review.title}</h3>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-ink-600">
                {reviewerName(review.customerName)} &middot; {formatReviewDate(review.createdAt)}{" "}
                &middot;{" "}
                <span className="label-caps border border-line px-1.5 py-0.5">
                  Verified purchase
                </span>
              </p>
              <p className="mt-2 whitespace-pre-line break-words text-ink-900">{review.body}</p>
            </li>
          ))}
        </ul>
      ) : page > 1 ? (
        <p className="mt-4 text-ink-600">There are no more reviews.</p>
      ) : null}

      {page > 1 || hasMore ? (
        <nav aria-label="Review pages" className="mt-4 flex gap-6 text-sm text-ink-600">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} scroll={false} className={linkClass}>
              Newer reviews
            </Link>
          ) : null}
          {hasMore ? (
            <Link href={pageHref(page + 1)} scroll={false} className={linkClass}>
              Show more reviews
            </Link>
          ) : null}
        </nav>
      ) : null}

      <div id="write-review" className="mt-8 scroll-mt-6">
        {viewer.kind === "signed-out" ? (
          <p className="text-ink-600">
            Bought this?{" "}
            <a href={`/auth/login?returnTo=${encodeURIComponent(`/products/${slug}`)}`} className={linkClass}>
              Sign in to review
            </a>
            .
          </p>
        ) : viewer.kind === "not-eligible" ? (
          <p className="text-sm text-ink-600">
            Only customers who bought this product can review it.
          </p>
        ) : (
          <>
            <h3 className="font-semibold text-ink-900">
              {viewer.existing ? "Edit your review" : "Write a review"}
            </h3>
            {viewer.existing ? (
              <p className="mt-1 text-sm text-ink-600">{STATUS_NOTES[viewer.existing.status]}</p>
            ) : null}
            <ReviewForm productId={productId} existing={viewer.existing} />
          </>
        )}
      </div>
    </section>
  );
}
