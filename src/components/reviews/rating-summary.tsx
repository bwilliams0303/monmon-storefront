import { formatAverage, reviewCountLabel } from "@/lib/reviews/format";
import type { ReviewSummary } from "@/lib/reviews/service";
import { Stars } from "./stars";

/** Average, stars and count for the top of the product page; links down to the reviews. */
export function RatingSummary({ summary }: { summary: ReviewSummary }) {
  if (summary.count === 0) return null;
  return (
    <a
      href="#reviews"
      className="mt-2 inline-flex items-center gap-2 rounded text-sm text-neutral-700 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
    >
      <Stars rating={summary.average} className="text-lg" />
      <span>
        <span className="font-medium text-neutral-900">{formatAverage(summary.average)}</span>{" "}
        ({reviewCountLabel(summary.count)})
      </span>
    </a>
  );
}
