import { formatAverage, reviewCountLabel } from "@/lib/reviews/format";
import type { ReviewSummary } from "@/lib/reviews/service";
import { Stars } from "./stars";

/** Average, stars and count for the top of the product page; links down to the reviews. */
export function RatingSummary({ summary }: { summary: ReviewSummary }) {
  if (summary.count === 0) return null;
  return (
    <a
      href="#reviews"
      className="mt-3 inline-flex min-h-6 items-center gap-2 text-small text-stone hover:text-olive"
    >
      <Stars rating={summary.average} className="text-lg" />
      <span>
        <span className="font-medium text-moss">{formatAverage(summary.average)}</span>{" "}
        ({reviewCountLabel(summary.count)})
      </span>
    </a>
  );
}
