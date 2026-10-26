import { starsLabel } from "@/lib/reviews/format";

/**
 * Read-only star display with a text alternative ("4.5 out of 5 stars").
 * Partial stars are shown by clipping a row of filled Olive stars over a row of Olive outlines, so
 * empty stars stay visible (3:1 or better) and filled and empty differ by shape, not only colour.
 */
export function Stars({ rating, className = "" }: { rating: number; className?: string }) {
  const percent = Math.max(0, Math.min(5, rating)) * 20;
  return (
    <span
      role="img"
      aria-label={starsLabel(rating)}
      className={`relative inline-block whitespace-nowrap leading-none ${className}`}
    >
      <span aria-hidden="true" className="text-olive">
        ☆☆☆☆☆
      </span>
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 overflow-hidden text-olive"
        style={{ width: `${percent}%` }}
      >
        ★★★★★
      </span>
    </span>
  );
}
