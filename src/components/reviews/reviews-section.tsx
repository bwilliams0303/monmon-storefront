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
  "rounded underline hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

function pageHref(page: number): string {
  return `?reviews=${page}#reviews`;
}

/** Approved reviews plus the write/edit entry. User text is rendered as plain text. */
export function ReviewsSection({ productId, slug, summary, reviews, page, hasMore, viewer }: Props) {
  return (
    <section id="reviews" aria-labelledby="reviews-heading" className="mt-12 max-w-2xl scroll-mt-6">
      <h2 id="reviews-heading" className="text-lg font-semibold text-neutral-900">
        Reviews
      </h2>

      {summary.count > 0 ? (
        <p className="mt-2 flex items-center gap-2 text-neutral-700">
          <Stars rating={summary.average} className="text-xl" />
          <span>
            {formatAverage(summary.average)} out of 5, {reviewCountLabel(summary.count)}
          </span>
        </p>
      ) : (
        <p className="mt-2 text-neutral-700">No reviews yet.</p>
      )}

      {reviews.length > 0 ? (
        <ul className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200">
          {reviews.map((review) => (
            <li key={review.id} className="py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Stars rating={review.rating} className="text-lg" />
                {review.title ? (
                  <h3 className="font-medium text-neutral-900">{review.title}</h3>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-neutral-700">
                {reviewerName(review.customerName)} &middot; {formatReviewDate(review.createdAt)}{" "}
                &middot;{" "}
                <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-900">
                  Verified purchase
                </span>
              </p>
              <p className="mt-2 whitespace-pre-line break-words text-neutral-800">{review.body}</p>
            </li>
          ))}
        </ul>
      ) : page > 1 ? (
        <p className="mt-4 text-neutral-700">There are no more reviews.</p>
      ) : null}

      {page > 1 || hasMore ? (
        <nav aria-label="Review pages" className="mt-4 flex gap-6 text-sm text-neutral-700">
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
          <p className="text-neutral-700">
            Bought this?{" "}
            <a href={`/auth/login?returnTo=${encodeURIComponent(`/products/${slug}`)}`} className={linkClass}>
              Sign in to review
            </a>
            .
          </p>
        ) : viewer.kind === "not-eligible" ? (
          <p className="text-sm text-neutral-700">
            Only customers who bought this product can review it.
          </p>
        ) : (
          <>
            <h3 className="font-medium text-neutral-900">
              {viewer.existing ? "Edit your review" : "Write a review"}
            </h3>
            {viewer.existing ? (
              <p className="mt-1 text-sm text-neutral-700">{STATUS_NOTES[viewer.existing.status]}</p>
            ) : null}
            <ReviewForm productId={productId} existing={viewer.existing} />
          </>
        )}
      </div>
    </section>
  );
}
