// Pure display helpers for reviews.
import { SHOP_TIME_ZONE } from "@/lib/store-config";

/** 4.5 -> "4.5", 4 -> "4.0". */
export function formatAverage(average: number): string {
  return (Math.round(average * 10) / 10).toFixed(1);
}

/** Accessible text alternative for a star display: "4.5 out of 5 stars". */
export function starsLabel(rating: number): string {
  return `${formatAverage(rating)} out of 5 stars`;
}

export function reviewCountLabel(count: number): string {
  return count === 1 ? "1 review" : `${count} reviews`;
}

/** First name only (never a surname or an email), or "Verified buyer". */
export function reviewerName(fullName: string | null | undefined): string {
  const first = fullName?.trim().split(/\s+/)[0] ?? "";
  // An email address stored as a name must not leak.
  return first && !first.includes("@") ? first : "Verified buyer";
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: SHOP_TIME_ZONE,
});

export function formatReviewDate(date: Date): string {
  return dateFormat.format(date);
}
